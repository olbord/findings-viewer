import { McpServer, type CallToolResult, type SdkLogger, type ToolAnnotations } from '@modelcontextprotocol/server';
import type { FastifyBaseLogger } from 'fastify';
import { z } from 'zod';
import { listCasesQuerySchema } from '../schemas/case.js';
import { searchFindingsQuerySchema } from '../schemas/finding.js';
import { NotFoundError, ValidationError, type Services } from '../services/index.js';
import {
  getFindingInput,
  listCasesInput,
  searchFindingsInput,
  searchFindingsOutput,
  listCasesOutput,
  findingOutput,
} from './schemas.js';
import { toUntrustedJson, UNTRUSTED_DATA_INSTRUCTIONS, UNTRUSTED_DATA_NOTICE } from './untrusted.js';

export const MCP_SERVER_INFO = { name: 'politsei-findings', version: '1.0.0' } as const;

const SEARCH_DEFAULT_LIMIT = 20;

const INSTRUCTIONS =
  'Read-only lookup of OSINT findings collected for investigation cases. ' +
  'Use list_cases to see cases, search_findings to find findings by text and filters, ' +
  'and get_finding to read one finding in full. ' +
  UNTRUSTED_DATA_INSTRUCTIONS;

/** Every tool only reads from the app's own database */
const READ_ONLY: ToolAnnotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

/** Cacheable results (2026-07-28 requires ttlMs/cacheScope): the tool list and identity are static and the same for everyone */
const STATIC_PUBLIC = { ttlMs: 60 * 60 * 1000, cacheScope: 'public' } as const;

/** Error text is our own wording around the caller's own arguments, so it is not run through cleanText */
function toolError(message: string): CallToolResult {
  return { content: [{ type: 'text', text: message }], isError: true };
}

/** A successful result: the notice, then the data as JSON text (for clients that ignore structuredContent) */
function dataResult<T extends Record<string, unknown>>(data: T) {
  return {
    content: [
      { type: 'text' as const, text: UNTRUSTED_DATA_NOTICE },
      { type: 'text' as const, text: JSON.stringify(data) },
    ],
    structuredContent: data,
  };
}

/** Pages are fetched with one extra row to tell whether another page follows */
function paged<T>(rows: T[], offset: number, limit: number) {
  const hasMore = rows.length > limit;
  return { items: rows.slice(0, limit), offset, limit, hasMore, nextOffset: hasMore ? offset + limit : null };
}

/** Domain errors become tool errors the model can act on; anything else is logged and kept vague */
async function guarded(log: FastifyBaseLogger, run: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof ValidationError) {
      return toolError([err.message, ...err.details].join('\n'));
    }
    if (err instanceof NotFoundError) return toolError(err.message);
    log.error({ err }, 'MCP tool failed');
    return toolError('Internal error while reading findings. Try again later.');
  }
}

export function sdkLogger(log: FastifyBaseLogger): SdkLogger {
  const line = (args: unknown[]) => args.map(String).join(' ');
  return {
    debug: (...args: unknown[]) => log.debug(line(args)),
    warn: (...args: unknown[]) => log.warn(line(args)),
  };
}

/**
 * Builds the MCP server: three read-only tools over the shared service layer.
 * Called once per HTTP request (the protocol is stateless), so keep it cheap.
 */
export function createMcpServer(services: Services, log: FastifyBaseLogger): McpServer {
  const server = new McpServer(MCP_SERVER_INFO, {
    instructions: INSTRUCTIONS,
    // The tool list never changes at runtime, so there are no list_changed notifications to subscribe to
    capabilities: { tools: { listChanged: false } },
    cacheHints: { 'server/discover': STATIC_PUBLIC, 'tools/list': STATIC_PUBLIC },
    logger: sdkLogger(log),
    maxToolInputElements: 500,
  });

  server.registerTool(
    'search_findings',
    {
      title: 'Search findings',
      description:
        'Search findings by free text, with optional filters (case, case status, entity type, reliability, ' +
        'note template/parameters, observed time window). Returns one page of findings with their entity, ' +
        'reliability, source URL, observation time and notes. Page with offset/nextOffset.',
      inputSchema: searchFindingsInput,
      outputSchema: searchFindingsOutput,
      annotations: READ_ONLY,
    },
    (input) =>
      guarded(log, async () => {
        // Same validation and defaults as GET /findings
        const parsed = searchFindingsQuerySchema.safeParse({
          q: input.query,
          caseId: input.caseId,
          caseStatus: input.caseStatus,
          entityType: input.entityType,
          reliabilityType: input.reliabilityType,
          noteTemplate: input.noteTemplate,
          noteParameter: input.noteParameter?.map(({ parameter, value }) => `${parameter}:${value}`),
          hasNotes: input.hasNotes === undefined ? undefined : String(input.hasNotes),
          entityName: input.entityName,
          sourceUrl: input.sourceUrl,
          observedFrom: input.observedFrom,
          observedTo: input.observedTo,
          locale: input.locale,
          sort: input.sort,
          order: input.order,
          limit: input.limit ?? SEARCH_DEFAULT_LIMIT,
          offset: input.offset,
        });
        if (!parsed.success) return toolError(`Invalid arguments:\n${z.prettifyError(parsed.error)}`);

        const q = parsed.data;
        const rows = await services.findings.search({ ...q, limit: q.limit + 1 });
        const { items, ...page } = paged(rows, q.offset, q.limit);
        return dataResult(toUntrustedJson<z.infer<typeof searchFindingsOutput>>({ findings: items, ...page }));
      }),
  );

  server.registerTool(
    'get_finding',
    {
      title: 'Get finding',
      description:
        'Get one finding by its id: the numeric findingId or the findingCode (e.g. "F-10327"). ' +
        'Returns its case, entity, reliability, source URL, observation time and notes.',
      inputSchema: getFindingInput,
      outputSchema: findingOutput,
      annotations: READ_ONLY,
    },
    ({ id, locale = 'en' }) =>
      guarded(log, async () => {
        const finding =
          typeof id === 'number' || /^\d+$/.test(id)
            ? await services.findings.getById(Number(id), locale)
            : await services.findings.getByCode(id, locale);
        return dataResult(toUntrustedJson<z.infer<typeof findingOutput>>(finding));
      }),
  );

  server.registerTool(
    'list_cases',
    {
      title: 'List cases',
      description:
        'List investigation cases (id, code, title, status, created at), newest first, optionally by status. ' +
        'Use caseId with search_findings to get a case\'s findings. Page with offset/nextOffset.',
      inputSchema: listCasesInput,
      outputSchema: listCasesOutput,
      annotations: READ_ONLY,
    },
    (input) =>
      guarded(log, async () => {
        // Same defaults as GET /cases
        const q = listCasesQuerySchema.parse(input);
        const rows = await services.cases.list({ ...q, limit: q.limit + 1 });
        const { items, ...page } = paged(rows, q.offset, q.limit);
        return dataResult(toUntrustedJson<z.infer<typeof listCasesOutput>>({ cases: items, ...page }));
      }),
  );

  return server;
}
