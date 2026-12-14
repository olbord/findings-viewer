import { z } from 'zod';
import { caseSchema, caseStatusSchema } from '../schemas/case.js';
import { entityTypeNameSchema } from '../schemas/entity.js';
import { findingSearchResultSchema, findingSortSchema, RELIABILITY_NOT_SET } from '../schemas/finding.js';
import { localeCodeSchema, noteKeySchema, noteParameterKeySchema } from '../schemas/note.js';

// Tool input/output schemas. Inputs are JSON-shaped (arrays, booleans, objects)
// rather than query strings; the tools map them onto the shared query schemas
// in ../schemas, so validation and defaults stay the same as over HTTP.

const MAX_LIST_FILTER_VALUES = 20;
const list = <T extends z.ZodType>(item: T) => z.array(item).min(1).max(MAX_LIST_FILTER_VALUES).optional();

const localeInput = localeCodeSchema.optional().describe('Language notes are rendered in: "en" (default) or "et"');

export const searchFindingsInput = z.object({
  query: z
    .string()
    .trim()
    .min(1)
    .max(255)
    .describe(
      'Free-text search: case-insensitive substring of entity name, finding code (e.g. "F-10327"), ' +
        'case code (e.g. "C-109"), case title or source URL',
    ),
  caseId: list(z.number().int().positive()).describe('Any of these case ids (caseId from list_cases)'),
  caseStatus: list(caseStatusSchema).describe('Any of these case statuses'),
  entityType: list(entityTypeNameSchema).describe('Any of these entity types'),
  reliabilityType: list(z.string().min(1).max(16)).describe(
    `Any of these reliability codes: "unverified", "low", "medium", "high", or "${RELIABILITY_NOT_SET}" for not set`,
  ),
  noteTemplate: list(noteKeySchema).describe('Has a note of any of these templates'),
  noteParameter: list(
    z.object({
      parameter: noteParameterKeySchema,
      value: z.string().min(1).max(64).describe('e.g. "domain" for parameter "entity"'),
    }),
  ).describe('Note parameter values that must all match, on notes of the chosen noteTemplate values if any'),
  hasNotes: z.boolean().optional().describe('true = has at least one note, false = has none'),
  entityName: z.string().min(1).max(255).optional().describe('Case-insensitive substring of the entity name'),
  sourceUrl: z.string().min(1).max(2048).optional().describe('Case-insensitive substring of the source URL'),
  observedFrom: z.iso
    .datetime({ offset: true })
    .optional()
    .describe('Observed at or after, ISO 8601 date-time with offset'),
  observedTo: z.iso.datetime({ offset: true }).optional().describe('Observed at or before, ISO 8601 date-time with offset'),
  locale: localeInput,
  sort: findingSortSchema.optional().describe('Sort field, default observedAt'),
  order: z.enum(['asc', 'desc']).optional().describe('Default desc'),
  limit: z.number().int().min(1).max(100).optional().describe('Page size, default 20'),
  offset: z.number().int().min(0).optional().describe('Page start, default 0; use nextOffset from the previous page'),
});
export type SearchFindingsInput = z.infer<typeof searchFindingsInput>;

export const getFindingInput = z.object({
  id: z
    .union([z.number().int().positive(), z.string().trim().min(1).max(32)])
    .describe('findingId (number, e.g. 42) or findingCode (e.g. "F-10327")'),
  locale: localeInput,
});

export const listCasesInput = z.object({
  status: caseStatusSchema.optional().describe('Only cases with this status'),
  limit: z.number().int().min(1).max(100).optional().describe('Page size, default 50'),
  offset: z.number().int().min(0).optional().describe('Page start, default 0; use nextOffset from the previous page'),
});

// Outputs: the service result shapes with dates as ISO 8601 strings (tool results are JSON)

const isoDateTime = z.iso.datetime();

export const findingOutput = findingSearchResultSchema.extend({ observedAt: isoDateTime, createdAt: isoDateTime });
export const caseOutput = caseSchema.extend({ createdAt: isoDateTime });

const page = {
  offset: z.number().int(),
  limit: z.number().int(),
  hasMore: z.boolean(),
  /** offset of the next page, null on the last page */
  nextOffset: z.number().int().nullable(),
};

export const searchFindingsOutput = z.object({ findings: z.array(findingOutput), ...page });
export const listCasesOutput = z.object({ cases: z.array(caseOutput), ...page });
