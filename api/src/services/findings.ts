import type { CaseStatus } from '../schemas/case.js';
import type { EntityTypeName } from '../schemas/entity.js';
import {
  RELIABILITY_NOT_SET,
  type FindingFacets,
  type FindingFilters,
  type FindingSearchResult,
  type FindingSort,
  type SearchFindingsQuery,
} from '../schemas/finding.js';
import type {
  LocaleCode,
  NoteKey,
  NoteParameterKey,
  NoteParameterValues,
  RenderedNote,
} from '../schemas/note.js';
import type { Queryable } from './db.js';
import { NotFoundError, ValidationError } from './errors.js';
import {
  loadNoteTemplateDefinitions,
  renderNote,
  validateParameterFilters,
  type NoteTemplateDefinitions,
} from './notes.js';

interface FindingRow {
  findingId: number;
  findingCode: string;
  caseId: number;
  caseCode: string;
  entityId: number;
  entityName: string;
  entityTypeName: EntityTypeName;
  reliabilityCode: string | null;
  reliabilityName: string | null;
  sourceUrl: string;
  observedAt: Date;
  createdAt: Date;
}

interface NoteRow {
  findingId: number;
  findingNoteId: number;
  noteKey: NoteKey;
  parameterKey: NoteParameterKey | null;
  valueCode: string | null;
}

/** Escapes LIKE wildcards so user input is matched literally. */
function likeContains(value: string): string {
  return `%${value.replace(/[\\%_]/g, '\\$&')}%`;
}

/** Collects positional query parameters */
class SqlParams {
  readonly values: unknown[] = [];

  bind(value: unknown): string {
    this.values.push(value);
    return `$${this.values.length}`;
  }
}

/** Joins every filter condition below can reference */
const FINDING_FROM = `
           FROM finding f
           JOIN investigation_case c     ON c.case_id = f.case_id
           JOIN entity e                 ON e.entity_id = f.entity_id
           JOIN entity_type et           ON et.entity_type_id = e.entity_type_id
           LEFT JOIN reliability_type rt ON rt.reliability_type_id = f.reliability_type_id`;

/** Columns (on FINDING_FROM) for a FindingRow */
const FINDING_COLUMNS = `
                f.finding_id          AS "findingId",
                f.finding_code        AS "findingCode",
                f.case_id             AS "caseId",
                c.case_code           AS "caseCode",
                e.entity_id           AS "entityId",
                e.entity_name         AS "entityName",
                et.entity_type_name   AS "entityTypeName",
                rt.reliability_code   AS "reliabilityCode",
                rt.reliability_name   AS "reliabilityName",
                f.source_url          AS "sourceUrl",
                f.observed_at         AS "observedAt",
                f.created_at          AS "createdAt"`;

/** Loads the notes of `findings`, renders/validates each in `locale` and shapes the API result */
async function withRenderedNotes(
  db: Queryable,
  findings: FindingRow[],
  defs: NoteTemplateDefinitions,
  locale: LocaleCode,
): Promise<FindingSearchResult[]> {
  if (findings.length === 0) return [];

  const { rows: noteRows } = await db.query<NoteRow>(
    `SELECT fn.finding_id      AS "findingId",
            fn.finding_note_id AS "findingNoteId",
            nt.note_key        AS "noteKey",
            np.parameter_key   AS "parameterKey",
            npv.value_code     AS "valueCode"
       FROM finding_note fn
       JOIN note_template nt                ON nt.note_template_id = fn.note_template_id
       LEFT JOIN finding_note_parameter fnp ON fnp.finding_note_id = fn.finding_note_id
       LEFT JOIN note_parameter np          ON np.note_parameter_id = fnp.note_parameter_id
       LEFT JOIN note_parameter_value npv   ON npv.note_parameter_value_id = fnp.note_parameter_value_id
      WHERE fn.finding_id = ANY($1::bigint[])
      ORDER BY fn.finding_note_id, np.note_parameter_id`,
    [findings.map((f) => f.findingId)],
  );

  // Group parameter rows into notes, then render/validate each note
  const notes = new Map<number, { findingId: number; noteKey: NoteKey; parameters: NoteParameterValues }>();
  for (const row of noteRows) {
    let note = notes.get(row.findingNoteId);
    if (!note) {
      note = { findingId: row.findingId, noteKey: row.noteKey, parameters: {} };
      notes.set(row.findingNoteId, note);
    }
    if (row.parameterKey !== null && row.valueCode !== null) note.parameters[row.parameterKey] = row.valueCode;
  }
  const notesByFinding = new Map<number, RenderedNote[]>();
  for (const [findingNoteId, n] of notes) {
    const rendered = renderNote(findingNoteId, n.noteKey, n.parameters, defs.get(n.noteKey), locale);
    notesByFinding.set(n.findingId, [...(notesByFinding.get(n.findingId) ?? []), rendered]);
  }

  return findings.map((f) => ({
    findingId: f.findingId,
    findingCode: f.findingCode,
    caseId: f.caseId,
    caseCode: f.caseCode,
    entity: { entityId: f.entityId, entityName: f.entityName, entityTypeName: f.entityTypeName },
    reliability:
      f.reliabilityCode !== null && f.reliabilityName !== null
        ? { reliabilityCode: f.reliabilityCode, reliabilityName: f.reliabilityName }
        : null,
    sourceUrl: f.sourceUrl,
    observedAt: f.observedAt,
    createdAt: f.createdAt,
    notes: notesByFinding.get(f.findingId) ?? [],
  }));
}

const HAS_NOTES ='EXISTS (SELECT 1 FROM finding_note fn WHERE fn.finding_id = f.finding_id)';

/** Filters that are also OR-facets; a facet's counts ignore its own filter */
type FacetFilter = 'caseId' | 'caseStatus' | 'entityType' | 'reliabilityType' | 'noteTemplate' | 'hasNotes';

function whereClause(conditions: string[]): string {
  return conditions.length > 0 ? `WHERE ${conditions.join('\n            AND ')}` : '';
}

/** SQL conditions (on FINDING_FROM) for every filter in q except `skip` */
function filterConditions(q: FindingFilters, params: SqlParams, skip?: FacetFilter): string[] {
  const where: string[] = [];

  if (q.caseId?.length && skip !== 'caseId') where.push(`f.case_id = ANY(${params.bind(q.caseId)}::bigint[])`);
  if (q.caseStatus?.length && skip !== 'caseStatus') {
    where.push(`c.status = ANY(${params.bind(q.caseStatus)}::varchar[])`);
  }

  if (q.q !== undefined) {
    const p = params.bind(likeContains(q.q));
    where.push(`(e.entity_name ILIKE ${p}
              OR f.finding_code ILIKE ${p}
              OR c.case_code ILIKE ${p}
              OR c.title ILIKE ${p}
              OR f.source_url ILIKE ${p})`);
  }

  const templates = skip === 'noteTemplate' ? [] : (q.noteTemplate ?? []);
  const templatesRef = templates.length > 0 ? params.bind(templates) : null;
  if (templatesRef) {
    where.push(`EXISTS (
          SELECT 1 FROM finding_note fn
            JOIN note_template nt ON nt.note_template_id = fn.note_template_id
           WHERE fn.finding_id = f.finding_id
             AND nt.note_key = ANY(${templatesRef}::varchar[]))`);
  }

  for (const { key, value } of q.noteParameter ?? []) {
    where.push(`EXISTS (
          SELECT 1 FROM finding_note fn
            JOIN note_template nt           ON nt.note_template_id = fn.note_template_id
            JOIN finding_note_parameter fnp ON fnp.finding_note_id = fn.finding_note_id
            JOIN note_parameter np          ON np.note_parameter_id = fnp.note_parameter_id
            JOIN note_parameter_value npv   ON npv.note_parameter_value_id = fnp.note_parameter_value_id
           WHERE fn.finding_id = f.finding_id
             AND np.parameter_key = ${params.bind(key)}
             AND npv.value_code = ${params.bind(value)}
             ${templatesRef ? `AND nt.note_key = ANY(${templatesRef}::varchar[])` : ''})`);
  }

  if (q.hasNotes !== undefined && skip !== 'hasNotes') where.push(q.hasNotes ? HAS_NOTES : `NOT ${HAS_NOTES}`);

  if (q.reliabilityType?.length && skip !== 'reliabilityType') {
    const codes = q.reliabilityType.filter((c) => c !== RELIABILITY_NOT_SET);
    const any: string[] = [];
    if (codes.length > 0) any.push(`rt.reliability_code = ANY(${params.bind(codes)}::varchar[])`);
    if (codes.length < q.reliabilityType.length) any.push('f.reliability_type_id IS NULL');
    where.push(`(${any.join(' OR ')})`);
  }

  if (q.entityType?.length && skip !== 'entityType') {
    where.push(`et.entity_type_name = ANY(${params.bind(q.entityType)}::varchar[])`);
  }
  if (q.entityId !== undefined) where.push(`f.entity_id = ${params.bind(q.entityId)}`);
  if (q.entityName !== undefined) where.push(`e.entity_name ILIKE ${params.bind(likeContains(q.entityName))}`);
  if (q.sourceUrl !== undefined) where.push(`f.source_url ILIKE ${params.bind(likeContains(q.sourceUrl))}`);
  if (q.observedFrom) where.push(`f.observed_at >= ${params.bind(q.observedFrom)}`);
  if (q.observedTo) where.push(`f.observed_at <= ${params.bind(q.observedTo)}`);

  return where;
}

function assertValidParameterFilters(defs: NoteTemplateDefinitions, q: FindingFilters): void {
  const issues = validateParameterFilters(defs, q.noteTemplate ?? [], q.noteParameter ?? []);
  if (issues.length > 0) throw new ValidationError('Invalid note parameter filter', issues);
}

const SORT_EXPRESSIONS: Record<FindingSort, string> = {
  observedAt: 'f.observed_at',
  findingCode: 'f.finding_code',
  caseCode: 'c.case_code',
  entityName: 'lower(e.entity_name)',
  entityType: 'et.entity_type_name',
  reliability: 'rt.sort_order',
};

export function createFindingService(db: Queryable) {
  /** `condition` must reference the single bound value as $1 */
  async function getOne(condition: string, value: unknown, notFound: string, locale: LocaleCode) {
    const { rows } = await db.query<FindingRow>(
      `SELECT ${FINDING_COLUMNS}
        ${FINDING_FROM}
        WHERE ${condition}`,
      [value],
    );
    if (rows.length === 0) throw new NotFoundError(notFound);
    const [finding] = await withRenderedNotes(db, rows, await loadNoteTemplateDefinitions(db, locale), locale);
    return finding!;
  }

  return {
    async search(q: SearchFindingsQuery): Promise<FindingSearchResult[]> {
      const defs = await loadNoteTemplateDefinitions(db, q.locale);
      assertValidParameterFilters(defs, q);

      const params = new SqlParams();
      const where = filterConditions(q, params);
      // sort and order are enum-validated, so safe to interpolate
      const dir = q.order === 'asc' ? 'ASC' : 'DESC';
      const orderBy = `${SORT_EXPRESSIONS[q.sort]} ${dir} NULLS LAST, f.finding_id ${dir}`;

      const { rows } = await db.query<FindingRow>(
        `SELECT ${FINDING_COLUMNS}
          ${FINDING_FROM}
          ${whereClause(where)}
          ORDER BY ${orderBy}
          LIMIT ${params.bind(q.limit)} OFFSET ${params.bind(q.offset)}`,
        params.values,
      );
      return withRenderedNotes(db, rows, defs, q.locale);
    },

    /** One finding by its id, with notes rendered in `locale` */
    async getById(findingId: number, locale: LocaleCode): Promise<FindingSearchResult> {
      return getOne('f.finding_id = $1', findingId, `Finding ${findingId} not found`, locale);
    },

    /** One finding by its code (e.g. "F-10327", case-insensitive), with notes rendered in `locale` */
    async getByCode(findingCode: string, locale: LocaleCode): Promise<FindingSearchResult> {
      const code = findingCode.trim().toUpperCase();
      return getOne('f.finding_code = $1', code, `Finding ${code} not found`, locale);
    },

    async facets(q: FindingFilters): Promise<FindingFacets> {
      assertValidParameterFilters(await loadNoteTemplateDefinitions(db, null), q);

      /** Finding counts grouped by `columns` (positional GROUP BY 1..n), under every filter except `skip` */
      const countBy = async <R>(
        columns: string[],
        { skip, join = '', extra }: { skip?: FacetFilter; join?: string; extra?: (p: SqlParams) => string[] } = {},
      ): Promise<(R & { count: number })[]> => {
        const params = new SqlParams();
        const where = [...filterConditions(q, params, skip), ...(extra?.(params) ?? [])];
        const positions = columns.map((_, i) => i + 1).join(', ');
        const { rows } = await db.query<R & { count: number }>(
          `SELECT ${columns.join(', ')}, count(DISTINCT f.finding_id)::int AS count
          ${FINDING_FROM}
          ${join}
          ${whereClause(where)}
          GROUP BY ${positions}
          ORDER BY ${positions}`,
          params.values,
        );
        return rows;
      };

      const templates = q.noteTemplate ?? [];
      const [[totalRow], caseId, caseStatus, entityType, reliabilityType, noteTemplate, noteParameter, hasNotes] =
        await Promise.all([
          countBy<object>(["'all' AS bucket"]),
          countBy<{ caseId: number; caseCode: string }>(['c.case_id AS "caseId"', 'c.case_code AS "caseCode"'], {
            skip: 'caseId',
          }),
          countBy<{ value: CaseStatus }>(['c.status AS value'], {
            skip: 'caseStatus',
          }),
          countBy<{ value: EntityTypeName }>(['et.entity_type_name AS value'], { skip: 'entityType' }),
          countBy<{ value: string }>([`COALESCE(rt.reliability_code, '${RELIABILITY_NOT_SET}') AS value`], {
            skip: 'reliabilityType',
          }),
          countBy<{ value: NoteKey }>(['nt.note_key AS value'], {
            skip: 'noteTemplate',
            join: `JOIN finding_note fn  ON fn.finding_id = f.finding_id
           JOIN note_template nt ON nt.note_template_id = fn.note_template_id`,
          }),
          countBy<{ value: string }>([`np.parameter_key || ':' || npv.value_code AS value`], {
            join: `JOIN finding_note fn             ON fn.finding_id = f.finding_id
           JOIN note_template nt           ON nt.note_template_id = fn.note_template_id
           JOIN finding_note_parameter fnp ON fnp.finding_note_id = fn.finding_note_id
           JOIN note_parameter np          ON np.note_parameter_id = fnp.note_parameter_id
           JOIN note_parameter_value npv   ON npv.note_parameter_value_id = fnp.note_parameter_value_id`,
            // Same template scope as the noteParameter filter itself
            extra: (p) => (templates.length > 0 ? [`nt.note_key = ANY(${p.bind(templates)}::varchar[])`] : []),
          }),
          countBy<{ value: boolean }>([`${HAS_NOTES} AS value`], { skip: 'hasNotes' }),
        ]);

      const valueCounts = <V>(rows: { value: V; count: number }[]) =>
        rows.map(({ value, count }) => ({ value, count }));

      return {
        total: totalRow?.count ?? 0,
        facets: {
          caseId: caseId.map(({ caseId, caseCode, count }) => ({ caseId, caseCode, count })),
          caseStatus: valueCounts(caseStatus),
          entityType: valueCounts(entityType),
          reliabilityType: valueCounts(reliabilityType),
          noteTemplate: valueCounts(noteTemplate),
          noteParameter: valueCounts(noteParameter),
          hasNotes: valueCounts(hasNotes),
        },
      };
    },
  };
}

export type FindingService = ReturnType<typeof createFindingService>;
