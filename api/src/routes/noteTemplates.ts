import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  localeQuerySchema,
  noteKeyParamsSchema,
  noteParameterDefinitionSchema,
  noteTemplateSummarySchema,
} from '../schemas/note.js';

export const noteTemplateRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/note-templates',
    { schema: { querystring: localeQuerySchema, response: { 200: z.array(noteTemplateSummarySchema) } } },
    (req) => app.services.noteTemplates.list(req.query.locale),
  );

  app.get(
    '/note-templates/:noteKey/parameters',
    { schema: { params: noteKeyParamsSchema, response: { 200: z.array(noteParameterDefinitionSchema) } } },
    (req) => app.services.noteTemplates.listParameters(req.params.noteKey),
  );
};
