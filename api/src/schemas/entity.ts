import { z } from 'zod';

// Mirrors the entity_type seed rows in db/seed_data.sql
export const entityTypeNameSchema = z.enum(['ip', 'alias', 'wallet', 'domain', 'handle', 'email']);
export type EntityTypeName = z.infer<typeof entityTypeNameSchema>;

export const entitySchema = z.object({
  entityId: z.number().int(),
  entityTypeId: z.number().int(),
  entityName: z.string(),
  firstSeenAt: z.date().nullable(),
  lastSeenAt: z.date().nullable(),
});
export type Entity = z.infer<typeof entitySchema>;
