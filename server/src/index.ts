import { buildApp } from './app.js';
import { env } from './config/env.js';
import { disconnectPrisma, prisma } from './db/prisma.js';
import { sseHub } from './sse/hub.js';
import { logger } from './utils/logger.js';

async function start(): Promise<void> {
  await prisma.$connect();
  logger.info(
    {
      appMode: env.APP_MODE,
      demoFallbackMode: env.DEMO_FALLBACK_MODE,
      port: env.SERVER_PORT,
    },
    'Database connected, starting Fastify server',
  );

  const app = await buildApp();

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutting down server gracefully');
    sseHub.closeAll();
    try {
      await app.close();
      await disconnectPrisma();
      process.exit(0);
    } catch (err) {
      logger.error({ err }, 'Error during shutdown');
      process.exit(1);
    }
  };

  process.once('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.once('SIGTERM', () => {
    void shutdown('SIGTERM');
  });

  await app.listen({ port: env.SERVER_PORT, host: '0.0.0.0' });
  logger.info(`Automation server listening on http://localhost:${env.SERVER_PORT}`);
}

start().catch((err: unknown) => {
  logger.error({ err }, 'Failed to start automation server');
  process.exit(1);
});
