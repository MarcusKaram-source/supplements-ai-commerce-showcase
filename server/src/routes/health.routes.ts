import type { FastifyPluginAsync } from 'fastify';
import { env } from '../config/env.js';
import { sseHub } from '../sse/hub.js';

export const healthRoutes: FastifyPluginAsync = async (app) => {
  app.get('/health', async () => {
    return {
      status: 'ok',
      appMode: env.APP_MODE,
      demoFallbackMode: env.DEMO_FALLBACK_MODE,
      sseClients: sseHub.getClientCount(),
      timestamp: new Date().toISOString(),
    };
  });
};
