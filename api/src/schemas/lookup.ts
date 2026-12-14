import { z } from 'zod';

export const entityTypeSchema = z.object({
  entityTypeId: z.number().int(),
  entityTypeName: z.string(),
});
export type EntityType = z.infer<typeof entityTypeSchema>;

export const reliabilityTypeSchema = z.object({
  reliabilityTypeId: z.number().int(),
  reliabilityCode: z.string(),
  reliabilityName: z.string(),
  sortOrder: z.number().int(),
  description: z.string().nullable(),
});
export type ReliabilityType = z.infer<typeof reliabilityTypeSchema>;
