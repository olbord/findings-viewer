import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

const healthSchema = z.object({
  status: z.enum(['ok', 'degraded']),
  database: z.enum(['up', 'down']),
});

export const healthRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/health',
    { schema: { response: { 200: healthSchema, 503: healthSchema } } },
    async (_req, reply) => {
      const dbUp = await app.services.health.isDatabaseUp();
      return reply
        .code(dbUp ? 200 : 503)
        .send({ status: dbUp ? 'ok' : 'degraded', database: dbUp ? 'up' : 'down' });
    },
  );
};
