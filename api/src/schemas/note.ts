import { z } from 'zod';
import { entityTypeNameSchema } from './entity.js';

// Structured notes, see docs/data_model_patterns.md.
// The enums below mirror the seed rows in db/seed_data.sql.

export const localeCodeSchema = z.enum(['en', 'et']);
export type LocaleCode = z.infer<typeof localeCodeSchema>;

export const noteKeySchema = z.enum([
  'low_confidence',
  'registered_before_incident',
  'beaconing',
  'phishing_kit_config',
  'c2_range',
  'leaked_chat_mention',
  'reused_password_hash',
  'same_paste',
  'phishing_campaign_flag',
  'same_ip_message',
  'encrypted_file_on_server',
  'night_logins',
]);
export type NoteKey = z.infer<typeof noteKeySchema>;

export const noteParameterKeySchema = z.enum(['entity', 'interval', 'lead_time', 'count', 'source_count']);
export type NoteParameterKey = z.infer<typeof noteParameterKeySchema>;

export const localeSchema = z.object({
  localeCode: localeCodeSchema,
  localeName: z.string(),
});
export type Locale = z.infer<typeof localeSchema>;

export const noteTemplateSchema = z.object({
  noteTemplateId: z.number().int(),
  noteKey: noteKeySchema,
});
export type NoteTemplate = z.infer<typeof noteTemplateSchema>;

export const noteTemplateTextSchema = z.object({
  noteTemplateId: z.number().int(),
  localeCode: localeCodeSchema,
  /** May contain {parameter_key} placeholders, e.g. "{entity} resolved to known C2 range." */
  templateText: z.string(),
});
export type NoteTemplateText = z.infer<typeof noteTemplateTextSchema>;

export const noteParameterSchema = z.object({
  noteParameterId: z.number().int(),
  parameterKey: noteParameterKeySchema,
});
export type NoteParameter = z.infer<typeof noteParameterSchema>;

export const noteParameterValueSchema = z.object({
  noteParameterValueId: z.number().int(),
  noteParameterId: z.number().int(),
  valueCode: z.string(),
  /** Set only for values of the entity parameter */
  entityTypeId: z.number().int().nullable(),
});
export type NoteParameterValue = z.infer<typeof noteParameterValueSchema>;

export const noteTemplateParameterSchema = z.object({
  noteTemplateId: z.number().int(),
  noteParameterId: z.number().int(),
  isRequired: z.boolean(),
});
export type NoteTemplateParameter = z.infer<typeof noteTemplateParameterSchema>;

// ---------------------------------------------------------------------------
// API shapes
// ---------------------------------------------------------------------------

export const localeQuerySchema = z.object({
  locale: localeCodeSchema.default('en'),
});

export const noteKeyParamsSchema = z.object({
  noteKey: noteKeySchema,
});

export const noteParameterOptionSchema = z.object({
  valueCode: z.string(),
  /** Set only for values of the entity parameter */
  entityTypeName: entityTypeNameSchema.nullable(),
});
export type NoteParameterOption = z.infer<typeof noteParameterOptionSchema>;

/** A parameter a template takes, with every value it allows */
export const noteParameterDefinitionSchema = z.object({
  parameterKey: noteParameterKeySchema,
  isRequired: z.boolean(),
  values: z.array(noteParameterOptionSchema),
});
export type NoteParameterDefinition = z.infer<typeof noteParameterDefinitionSchema>;

export const noteTemplateSummarySchema = z.object({
  noteKey: noteKeySchema,
  /** Template text in the requested locale, with {parameter_key} placeholders */
  text: z.string().nullable(),
  /** Same as GET /note-templates/:noteKey/parameters */
  parameters: z.array(noteParameterDefinitionSchema),
});
export type NoteTemplateSummary = z.infer<typeof noteTemplateSummarySchema>;

export const noteParameterValuesSchema = z.partialRecord(noteParameterKeySchema, z.string());
export type NoteParameterValues = z.infer<typeof noteParameterValuesSchema>;

/** A finding note rendered in one locale and validated against its template */
export const renderedNoteSchema = z.object({
  findingNoteId: z.number().int(),
  noteKey: noteKeySchema,
  /** Rendered text; null when the note is invalid */
  text: z.string().nullable(),
  parameters: noteParameterValuesSchema,
  isValid: z.boolean(),
  issues: z.array(z.string()),
});
export type RenderedNote = z.infer<typeof renderedNoteSchema>;
