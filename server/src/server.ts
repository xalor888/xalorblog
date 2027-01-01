import { buildApp } from './app.js';
import { closeDb } from './db/client.js';
import { assertDbPassword, env } from './env.js';
import { logger } from './logger.js';
import { loadPersistedTickets } from './services/pass.js';
import { loadPersistedBans } from './services/reputation.js';
import { reloadSecurityConfig } from './services/securitySettings.js';

async function main() {
  assertDbPassword();
  await Promise.all([reloadSecurityConfig(true), loadPersistedBans(true), loadPersistedTickets()]);
  const app = await buildApp();
  await app.listen({ port: env.port, host: env.listenHost });
  logger.info({ port: env.port, host: env.listenHost, apiPrefix: env.apiPrefix }, 'Xalorblog Fastify v2 server listening');

  const shutdown = async (sig: string) => {
    logger.info({ sig }, 'Shutting down server');
    try {
      await app.close();
      await closeDb();
    } finally {
      process.exit(0);
    }
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((err) => {
  logger.fatal({ err }, 'Server failed to start');
  process.exit(1);
});
