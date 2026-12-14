import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  findingFacetsSchema,
  findingFiltersQuerySchema,
  findingSearchResultSchema,
  searchFindingsQuerySchema,
} from '../schemas/finding.js';

export const findingRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/findings/facets',
    { schema: { querystring: findingFiltersQuerySchema, response: { 200: findingFacetsSchema } } },
    (req) => app.services.findings.facets(req.query),
  );

  app.get(
    '/findings',
    { schema: { querystring: searchFindingsQuerySchema, response: { 200: z.array(findingSearchResultSchema) } } },
    (req) => app.services.findings.search(req.query),
  );
};
