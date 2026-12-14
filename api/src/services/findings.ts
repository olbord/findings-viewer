import type { EntityTypeName } from '../schemas/entity.js';
import {
  RELIABILITY_NOT_SET,
  type FindingSearchResult,
  type SearchFindingsQuery,
} from '../schemas/finding.js';
import type { NoteKey, NoteParameterKey, NoteParameterValues, RenderedNote } from '../schemas/note.js';
import type { Queryable } from './db.js';
import { ValidationError } from './errors.js';
import { loadNoteTemplateDefinitions, renderNote, validateParameterFilters } from './notes.js';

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

export function createFindingService(db: Queryable) {
  return {
    async search(q: SearchFindingsQuery): Promise<FindingSearchResult[]> {
      const defs = await loadNoteTemplateDefinitions(db, q.locale);

      const templates = q.noteTemplate ?? [];
      const paramFilters = q.noteParameter ?? [];
      const issues = validateParameterFilters(defs, templates, paramFilters);
      if (issues.length > 0) throw new ValidationError('Invalid note parameter filter', issues);

      const values: unknown[] = [];
      const bind = (v: unknown) => {
        values.push(v);
        return `$${values.length}`;
      };
      const where: string[] = [];

      if (q.caseId !== undefined) where.push(`f.case_id = ${bind(q.caseId)}`);

      const templatesRef = templates.length > 0 ? bind(templates) : null;
      if (templatesRef) {
        where.push(`EXISTS (
          SELECT 1 FROM finding_note fn
            JOIN note_template nt ON nt.note_template_id = fn.note_template_id
           WHERE fn.finding_id = f.finding_id
             AND nt.note_key = ANY(${templatesRef}::varchar[]))`);
      }

      for (const { key, value } of paramFilters) {
        where.push(`EXISTS (
          SELECT 1 FROM finding_note fn
            JOIN note_template nt           ON nt.note_template_id = fn.note_template_id
            JOIN finding_note_parameter fnp ON fnp.finding_note_id = fn.finding_note_id
            JOIN note_parameter np          ON np.note_parameter_id = fnp.note_parameter_id
            JOIN note_parameter_value npv   ON npv.note_parameter_value_id = fnp.note_parameter_value_id
           WHERE fn.finding_id = f.finding_id
             AND np.parameter_key = ${bind(key)}
             AND npv.value_code = ${bind(value)}
             ${templatesRef ? `AND nt.note_key = ANY(${templatesRef}::varchar[])` : ''})`);
      }

      if (q.reliabilityType?.length) {
        const codes = q.reliabilityType.filter((c) => c !== RELIABILITY_NOT_SET);
        const any: string[] = [];
        if (codes.length > 0) any.push(`rt.reliability_code = ANY(${bind(codes)}::varchar[])`);
        if (codes.length < q.reliabilityType.length) any.push('f.reliability_type_id IS NULL');
        where.push(`(${any.join(' OR ')})`);
      }

      if (q.entityType?.length) where.push(`et.entity_type_name = ANY(${bind(q.entityType)}::varchar[])`);
      if (q.entityId !== undefined) where.push(`f.entity_id = ${bind(q.entityId)}`);
      if (q.entityName !== undefined) where.push(`e.entity_name ILIKE ${bind(likeContains(q.entityName))}`);
      if (q.sourceUrl !== undefined) where.push(`f.source_url ILIKE ${bind(likeContains(q.sourceUrl))}`);
      if (q.observedFrom) where.push(`f.observed_at >= ${bind(q.observedFrom)}`);
      if (q.observedTo) where.push(`f.observed_at <= ${bind(q.observedTo)}`);

      const { rows: findings } = await db.query<FindingRow>(
        `SELECT f.finding_id          AS "findingId",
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
                f.created_at          AS "createdAt"
           FROM finding f
           JOIN investigation_case c  ON c.case_id = f.case_id
           JOIN entity e              ON e.entity_id = f.entity_id
           JOIN entity_type et        ON et.entity_type_id = e.entity_type_id
           LEFT JOIN reliability_type rt ON rt.reliability_type_id = f.reliability_type_id
          ${where.length > 0 ? `WHERE ${where.join('\n            AND ')}` : ''}
          ORDER BY f.observed_at DESC, f.finding_id DESC
          LIMIT ${bind(q.limit)} OFFSET ${bind(q.offset)}`,
        values,
      );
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
        const rendered = renderNote(findingNoteId, n.noteKey, n.parameters, defs.get(n.noteKey), q.locale);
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
    },
  };
}

export type FindingService = ReturnType<typeof createFindingService>;
