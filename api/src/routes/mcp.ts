import rateLimit from '@fastify/rate-limit';
import { toNodeHandler } from '@modelcontextprotocol/node';
import { createMcpHandler, validateOriginHeader } from '@modelcontextprotocol/server';
import type { FastifyPluginAsync } from 'fastify';
import { createMcpServer, sdkLogger } from '../mcp/server.js';

export interface McpRouteOptions {
  /** Origin hostnames allowed to call /mcp from a browser; requests without an Origin header always pass */
  allowedOrigins: string[];
  /** Max /mcp requests per client IP per minute */
  rateLimitPerMinute: number;
}

/** Tool arguments are small; anything bigger is refused before it is parsed */
const MAX_REQUEST_BODY_BYTES = 64 * 1024;

/**
 * MCP over Streamable HTTP (protocol revision 2026-07-28) at /mcp.
 * Stateless: every POST builds a fresh server from the factory, so nothing is
 * kept between requests and GET/DELETE (2025-era session operations) get 405.
 */
export const mcpRoutes: FastifyPluginAsync<McpRouteOptions> = async (app, opts) => {
  const handler = createMcpHandler(() => createMcpServer(app.services, app.log), {
    // 2026-07-28 only: a 2025-era `initialize` gets UnsupportedProtocolVersionError naming 2026-07-28
    legacy: 'reject',
    maxRequestBodySize: MAX_REQUEST_BODY_BYTES,
    // No tool list changes to announce, so there is no reason to hold many subscriptions/listen streams open
    maxSubscriptions: 16,
    onerror: (err) => app.log.debug({ err }, 'MCP request rejected'),
    logger: sdkLogger(app.log),
  });
  const node = toNodeHandler(handler);
  app.addHook('onClose', () => handler.close());

  // Leave the body unread: the MCP handler reads it, so parse errors, content
  // types and the body size limit are answered as the MCP spec says.
  app.removeAllContentTypeParsers();
  app.addContentTypeParser('*', (_req, _payload, done) => done(null));

  await app.register(rateLimit, { global: false });

  app.route({
    method: ['POST', 'GET', 'DELETE'],
    url: '/mcp',
    config: { rateLimit: { max: opts.rateLimitPerMinute, timeWindow: '1 minute' } },
    // DNS rebinding protection: a browser page may only call /mcp from an allowed origin
    onRequest: (req, reply, done) => {
      const origin = validateOriginHeader(req.headers.origin, opts.allowedOrigins);
      if (origin.ok) return done();
      reply.code(403).send({ jsonrpc: '2.0', error: { code: -32600, message: origin.message } });
    },
    handler: (req, reply) => {
      reply.hijack();
      return node(req.raw, reply.raw);
    },
  });
};
