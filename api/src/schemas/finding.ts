import { z } from 'zod';
import { entityTypeNameSchema } from './entity.js';
import {
  localeCodeSchema,
  noteKeySchema,
  noteParameterKeySchema,
  renderedNoteSchema,
  type NoteParameterKey,
} from './note.js';

export const findingSchema = z.object({
  findingId: z.number().int(),
  findingCode: z.string(),
  caseId: z.number().int(),
  entityId: z.number().int(),
  /** null = not set */
  reliabilityTypeId: z.number().int().nullable(),
  sourceUrl: z.string(),
  observedAt: z.date(),
  createdAt: z.date(),
});
export type Finding = z.infer<typeof findingSchema>;

/** A finding with no rows here has no notes. */
export const findingNoteSchema = z.object({
  findingNoteId: z.number().int(),
  findingId: z.number().int(),
  noteTemplateId: z.number().int(),
});
export type FindingNote = z.infer<typeof findingNoteSchema>;

export const findingNoteParameterSchema = z.object({
  findingNoteId: z.number().int(),
  noteTemplateId: z.number().int(),
  noteParameterId: z.number().int(),
  noteParameterValueId: z.number().int(),
});
export type FindingNoteParameter = z.infer<typeof findingNoteParameterSchema>;

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

const MAX_LIST_FILTER_VALUES = 20;

/** Query param that may be given once (?a=1) or repeated (?a=1&a=2); always parsed to an array. */
function repeatable<T extends z.ZodType>(item: T) {
  return z
    .preprocess((v) => (Array.isArray(v) ? v : [v]), z.array(item).max(MAX_LIST_FILTER_VALUES))
    .optional();
}

const isoDateTimeSchema = z.iso.datetime({ offset: true }).transform((s) => new Date(s));

export interface NoteParameterFilter {
  key: NoteParameterKey;
  value: string;
}

/** "<parameter_key>:<value_code>", e.g. "entity:domain" or "lead_time:3 days" */
export const noteParameterFilterSchema = z.string().transform((raw, ctx): NoteParameterFilter => {
  const sep = raw.indexOf(':');
  const key = noteParameterKeySchema.safeParse(sep > 0 ? raw.slice(0, sep) : undefined);
  const value = sep > 0 ? raw.slice(sep + 1) : '';
  if (!key.success || value === '') {
    ctx.addIssue({
      code: 'custom',
      message: `Expected "<parameter>:<value>" with parameter one of ${noteParameterKeySchema.options.join(', ')}, e.g. "entity:domain"`,
    });
    return z.NEVER;
  }
  return { key: key.data, value };
});

/** Reliability filter value matching findings whose reliability is not set */
export const RELIABILITY_NOT_SET = 'none';

export const searchFindingsQuerySchema = z
  .object({
    caseId: z.coerce.number().int().positive().optional(),
    /** Any of these templates (OR) */
    noteTemplate: repeatable(noteKeySchema),
    /** All of these parameter values (AND), on notes of the chosen templates if any */
    noteParameter: repeatable(noteParameterFilterSchema),
    /** Any of these reliability codes (OR); "none" matches findings with no reliability set */
    reliabilityType: repeatable(z.string().min(1).max(16)),
    /** Any of these entity types (OR) */
    entityType: repeatable(entityTypeNameSchema),
    entityId: z.coerce.number().int().positive().optional(),
    /** Case-insensitive substring match */
    entityName: z.string().min(1).max(255).optional(),
    /** Case-insensitive substring match */
    sourceUrl: z.string().min(1).max(2048).optional(),
    /** Inclusive lower bound, ISO 8601 date-time */
    observedFrom: isoDateTimeSchema.optional(),
    /** Inclusive upper bound, ISO 8601 date-time */
    observedTo: isoDateTimeSchema.optional(),
    /** Language the notes are rendered in */
    locale: localeCodeSchema.default('en'),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    offset: z.coerce.number().int().min(0).default(0),
  })
  .refine((q) => !q.observedFrom || !q.observedTo || q.observedFrom <= q.observedTo, {
    message: 'observedFrom must not be after observedTo',
    path: ['observedFrom'],
  });
export type SearchFindingsQuery = z.infer<typeof searchFindingsQuerySchema>;

export const findingSearchResultSchema = z.object({
  findingId: z.number().int(),
  findingCode: z.string(),
  caseId: z.number().int(),
  caseCode: z.string(),
  entity: z.object({
    entityId: z.number().int(),
    entityName: z.string(),
    entityTypeName: entityTypeNameSchema,
  }),
  /** null = not set */
  reliability: z
    .object({
      reliabilityCode: z.string(),
      reliabilityName: z.string(),
    })
    .nullable(),
  sourceUrl: z.string(),
  observedAt: z.date(),
  createdAt: z.date(),
  notes: z.array(renderedNoteSchema),
});
export type FindingSearchResult = z.infer<typeof findingSearchResultSchema>;
