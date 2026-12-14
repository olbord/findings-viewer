import { z } from 'zod';
import { entityTypeNameSchema } from './entity.js';

export const entityTypeSchema = z.object({
  entityTypeId: z.number().int(),
  entityTypeName: entityTypeNameSchema,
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
