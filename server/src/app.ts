import cors from '@fastify/cors';
import Fastify, { type FastifyInstance } from 'fastify';
import { createContainer, type AppContainer } from './config/container.js';
import { env } from './config/env.js';
import { dashboardRoutes } from './routes/dashboard.routes.js';
import { createDemoRoutes } from './routes/demo.routes.js';
import { healthRoutes } from './routes/health.routes.js';
import { createWebhookRoutes } from './routes/webhooks.routes.js';
import { formatErrorResponse } from './utils/errors.js';
import { logger } from './utils/logger.js';

declare module 'fastify' {
  interface FastifyRequest {
    rawBody?: Buffer;
  }
}

export interface BuildAppOptions {
  container?: AppContainer;
}

export async function buildApp(
  options: BuildAppOptions = {},
): Promise<FastifyInstance> {
  const container = options.container ?? createContainer();

  const app = Fastify({
    logger: false,
    bodyLimit: 1024 * 1024,
  });

  // Preserve exact raw bytes for HMAC-SHA256 webhook signature verification.
  app.addContentTypeParser(
    'application/json',
    { parseAs: 'buffer' },
    (request, body, done) => {
      const buffer = Buffer.isBuffer(body) ? body : Buffer.from(body);
      request.rawBody = buffer;
      if (buffer.length === 0) {
        done(null, {});
        return;
      }
      try {
        done(null, JSON.parse(buffer.toString('utf8')) as unknown);
      } catch (err) {
        const parseError = err instanceof Error ? err : new Error('Invalid JSON');
        done(parseError, undefined);
      }
    },
  );

  await app.register(cors, {
    origin: (origin, callback) => {
      if (!origin) {
        callback(null, true);
        return;
      }
      if (env.corsAllowedOrigins.includes(origin)) {
        callback(null, true);
        return;
      }
      callback(null, false);
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'x-chatwoot-signature',
      'x-chatwoot-timestamp',
      'x-easyorders-signature',
      'x-jnt-signature',
    ],
    credentials: true,
  });

  app.setErrorHandler((err, request, reply) => {
    const isProduction = env.APP_MODE === 'production';
    const { statusCode, body } = formatErrorResponse(err, isProduction);
    if (statusCode >= 500) {
      logger.error({ err, url: request.url, method: request.method }, 'Unhandled request error');
    } else {
      logger.warn(
        { code: body.error.code, statusCode, url: request.url },
        body.error.message,
      );
    }
    return reply.code(statusCode).send(body);
  });

  await app.register(healthRoutes);
  await app.register(dashboardRoutes);
  await app.register(createWebhookRoutes(container));

  if (env.APP_MODE === 'demo') {
    await app.register(createDemoRoutes(container));
  }

  return app;
}
