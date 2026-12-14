import { z } from 'zod';

export const findingSchema = z.object({
  findingId: z.number().int(),
  findingCode: z.string(),
  caseId: z.number().int(),
  entityId: z.number().int(),
  reliabilityTypeId: z.number().int(),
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
