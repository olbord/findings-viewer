import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { entityTypeSchema, reliabilityTypeSchema } from '../schemas/lookup.js';
import { localeSchema } from '../schemas/note.js';

export const lookupRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/entity-types',
    { schema: { response: { 200: z.array(entityTypeSchema) } } },
    () => app.services.lookups.listEntityTypes(),
  );

  app.get(
    '/locales',
    { schema: { response: { 200: z.array(localeSchema) } } },
    () => app.services.lookups.listLocales(),
  );

  app.get(
    '/reliability-types',
    { schema: { response: { 200: z.array(reliabilityTypeSchema) } } },
    () => app.services.lookups.listReliabilityTypes(),
  );
};
