import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { caseIdParamsSchema, caseSchema, listCasesQuerySchema } from '../schemas/case.js';

export const caseRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/cases',
    { schema: { querystring: listCasesQuerySchema, response: { 200: z.array(caseSchema) } } },
    (req) => app.services.cases.list(req.query),
  );

  app.get(
    '/cases/:caseId',
    { schema: { params: caseIdParamsSchema, response: { 200: caseSchema } } },
    (req) => app.services.cases.getById(req.params.caseId),
  );
};
