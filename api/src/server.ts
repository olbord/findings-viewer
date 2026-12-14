import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createPool } from './db.js';
import { createServices } from './services/index.js';

const config = loadConfig();
const pool = createPool(config);
const app = buildApp({
  services: createServices(pool),
  logger: { level: config.API_LOG_LEVEL },
  mcp: { allowedOrigins: config.MCP_ALLOWED_ORIGINS, rateLimitPerMinute: config.MCP_RATE_LIMIT_PER_MINUTE },
});

app.addHook('onClose', () => pool.end());

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    app.log.info({ signal }, 'shutting down');
    await app.close();
    process.exit(0);
  });
}

try {
  await app.listen({ host: config.API_HOST, port: config.API_PORT });
} catch (err) {
  app.log.error(err);
  await pool.end();
  process.exit(1);
}
