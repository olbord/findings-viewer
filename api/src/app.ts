import Fastify, { type FastifyError, type FastifyServerOptions } from 'fastify';
import {
  hasZodFastifySchemaValidationErrors,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { caseRoutes } from './routes/cases.js';
import { findingRoutes } from './routes/findings.js';
import { healthRoutes } from './routes/health.js';
import { mcpRoutes, type McpRouteOptions } from './routes/mcp.js';
import { lookupRoutes } from './routes/lookups.js';
import { noteTemplateRoutes } from './routes/noteTemplates.js';
import { NotFoundError, ValidationError, type Services } from './services/index.js';

declare module 'fastify' {
  interface FastifyInstance {
    services: Services;
  }
}

export interface BuildAppOptions {
  services: Services;
  logger?: FastifyServerOptions['logger'];
  mcp?: Partial<McpRouteOptions>;
}

export function buildApp({ services, logger = true, mcp = {} }: BuildAppOptions) {
  const app = Fastify({ logger }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  app.decorate('services', services);

  app.setErrorHandler((err: FastifyError, req, reply) => {
    if (hasZodFastifySchemaValidationErrors(err)) {
      return reply.code(400).send({
        error: 'Bad Request',
        message: 'Request validation failed',
        details: err.validation,
      });
    }
    if (err instanceof ValidationError) {
      return reply.code(400).send({ error: 'Bad Request', message: err.message, details: err.details });
    }
    if (err instanceof NotFoundError) {
      return reply.code(404).send({ error: 'Not Found', message: err.message });
    }

    // Other Fastify errors (malformed JSON, 404 route, etc.) carry their own 4xx code
    if (err.statusCode && err.statusCode < 500) {
      return reply.code(err.statusCode).send({ error: err.name, message: err.message });
    }

    req.log.error(err);
    return reply.code(500).send({ error: 'Internal Server Error', message: 'Something went wrong' });
  });

  app.register(healthRoutes);
  app.register(lookupRoutes);
  app.register(caseRoutes);
  app.register(findingRoutes);
  app.register(noteTemplateRoutes);
  app.register(mcpRoutes, { allowedOrigins: [], rateLimitPerMinute: 120, ...mcp });

  return app;
}
