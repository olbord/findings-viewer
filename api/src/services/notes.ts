import type { EntityTypeName } from '../schemas/entity.js';
import type { NoteParameterFilter } from '../schemas/finding.js';
import type {
  LocaleCode,
  NoteKey,
  NoteParameterDefinition,
  NoteParameterKey,
  NoteParameterValues,
  NoteTemplateSummary,
  RenderedNote,
} from '../schemas/note.js';
import type { Queryable } from './db.js';
import { NotFoundError } from './errors.js';

export interface NoteTemplateDefinition {
  noteKey: NoteKey;
  /** Text in the locale the definitions were loaded for; null if there is none */
  text: string | null;
  parameters: NoteParameterDefinition[];
}

export type NoteTemplateDefinitions = Map<NoteKey, NoteTemplateDefinition>;

interface DefinitionRow {
  noteKey: NoteKey;
  templateText: string | null;
  parameterKey: NoteParameterKey | null;
  isRequired: boolean | null;
  valueCode: string | null;
  entityTypeName: EntityTypeName | null;
}

/** Loads every note template with its parameters and their allowed values. */
export async function loadNoteTemplateDefinitions(
  db: Queryable,
  locale: LocaleCode | null,
): Promise<NoteTemplateDefinitions> {
  const { rows } = await db.query<DefinitionRow>(
    `SELECT nt.note_key          AS "noteKey",
            ntt.template_text    AS "templateText",
            np.parameter_key     AS "parameterKey",
            ntp.is_required      AS "isRequired",
            npv.value_code       AS "valueCode",
            et.entity_type_name  AS "entityTypeName"
       FROM note_template nt
       LEFT JOIN note_template_text ntt
              ON ntt.note_template_id = nt.note_template_id AND ntt.locale_code = $1
       LEFT JOIN note_template_parameter ntp ON ntp.note_template_id = nt.note_template_id
       LEFT JOIN note_parameter np           ON np.note_parameter_id = ntp.note_parameter_id
       LEFT JOIN note_parameter_value npv    ON npv.note_parameter_id = np.note_parameter_id
       LEFT JOIN entity_type et              ON et.entity_type_id = npv.entity_type_id
      ORDER BY nt.note_template_id, np.note_parameter_id, npv.note_parameter_value_id`,
    [locale],
  );

  const defs: NoteTemplateDefinitions = new Map();
  for (const row of rows) {
    let def = defs.get(row.noteKey);
    if (!def) {
      def = { noteKey: row.noteKey, text: row.templateText, parameters: [] };
      defs.set(row.noteKey, def);
    }
    if (row.parameterKey === null) continue;

    let param = def.parameters.find((p) => p.parameterKey === row.parameterKey);
    if (!param) {
      param = { parameterKey: row.parameterKey, isRequired: row.isRequired ?? true, values: [] };
      def.parameters.push(param);
    }
    if (row.valueCode !== null) {
      param.values.push({ valueCode: row.valueCode, entityTypeName: row.entityTypeName });
    }
  }
  return defs;
}

const PLACEHOLDER = /\{([a-z][a-z0-9_]*)\}/g;

/**
 * Validates a stored note against its template and renders it.
 * The DB guarantees parameters are declared and values allowed; this adds the
 * checks the schema cannot express (required parameters, renderable text).
 * Invalid notes get text: null so a raw "{entity}" never reaches a client.
 */
export function renderNote(
  findingNoteId: number,
  noteKey: NoteKey,
  parameters: NoteParameterValues,
  def: NoteTemplateDefinition | undefined,
  locale: LocaleCode,
): RenderedNote {
  const issues: string[] = [];

  if (!def) {
    issues.push(`Unknown note template "${noteKey}"`);
  } else {
    for (const p of def.parameters) {
      if (p.isRequired && parameters[p.parameterKey] === undefined) {
        issues.push(`Missing required parameter "${p.parameterKey}"`);
      }
    }
    for (const [key, value] of Object.entries(parameters)) {
      const p = def.parameters.find((d) => d.parameterKey === key);
      if (!p) {
        issues.push(`Parameter "${key}" is not used by note template "${noteKey}"`);
      } else if (!p.values.some((v) => v.valueCode === value)) {
        issues.push(`"${value}" is not an allowed value of parameter "${key}"`);
      }
    }
    if (def.text === null) {
      issues.push(`Note template "${noteKey}" has no text in locale "${locale}"`);
    }
  }

  let text: string | null = null;
  if (issues.length === 0 && def?.text) {
    text = def.text.replace(PLACEHOLDER, (match, key: string) => parameters[key as NoteParameterKey] ?? match);
    const unresolved = [...text.matchAll(PLACEHOLDER)].map((m) => m[1]);
    if (unresolved.length > 0) {
      issues.push(`Unresolved placeholder(s): ${unresolved.join(', ')}`);
      text = null;
    }
  }

  return { findingNoteId, noteKey, text, parameters, isValid: issues.length === 0, issues };
}

/**
 * Checks note parameter search filters against the template definitions.
 * Each parameter must be taken by at least one of the chosen templates
 * (or by any template if none are chosen) and its value must be allowed.
 */
export function validateParameterFilters(
  defs: NoteTemplateDefinitions,
  templates: NoteKey[],
  filters: NoteParameterFilter[],
): string[] {
  const candidates = templates.length > 0 ? templates.flatMap((k) => defs.get(k) ?? []) : [...defs.values()];
  const scope = templates.length > 0 ? `note template(s) ${templates.join(', ')}` : 'any note template';
  const issues: string[] = [];

  for (const { key, value } of filters) {
    const param = candidates.flatMap((d) => d.parameters).find((p) => p.parameterKey === key);
    if (!param) {
      issues.push(`Parameter "${key}" is not used by ${scope}`);
    } else if (!param.values.some((v) => v.valueCode === value)) {
      const allowed = param.values.map((v) => v.valueCode).join(', ');
      issues.push(`"${value}" is not an allowed value of parameter "${key}" (allowed: ${allowed})`);
    }
  }
  return issues;
}

export function createNoteTemplateService(db: Queryable) {
  return {
    async list(locale: LocaleCode): Promise<NoteTemplateSummary[]> {
      const defs = await loadNoteTemplateDefinitions(db, locale);
      return [...defs.values()].map(({ noteKey, text, parameters }) => ({ noteKey, text, parameters }));
    },

    /** Every parameter the template takes, with its allowed values; [] if it takes none. */
    async listParameters(noteKey: NoteKey): Promise<NoteParameterDefinition[]> {
      const defs = await loadNoteTemplateDefinitions(db, null);
      const def = defs.get(noteKey);
      if (!def) throw new NotFoundError(`Note template ${noteKey} not found`);
      return def.parameters;
    },
  };
}

export type NoteTemplateService = ReturnType<typeof createNoteTemplateService>;
