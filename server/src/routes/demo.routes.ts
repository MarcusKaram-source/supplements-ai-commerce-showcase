import type { FastifyPluginAsync } from 'fastify';
import type { AppContainer } from '../config/container.js';
import {
  resetDemoState,
  runScene1,
  runScene2,
  runScene3,
} from '../domain/demo/demoRunner.service.js';

export function createDemoRoutes(container: AppContainer): FastifyPluginAsync {
  return async (app) => {
    app.post('/api/demo/trigger/scene1', async (_request, reply) => {
      const result = await runScene1(container);
      return reply.code(200).send({ ok: true, ...result });
    });

    app.post('/api/demo/trigger/scene2', async (_request, reply) => {
      const result = await runScene2(container);
      return reply.code(200).send({ ok: true, ...result });
    });

    app.post('/api/demo/trigger/scene3', async (_request, reply) => {
      const result = await runScene3(container);
      return reply.code(200).send({ ok: true, ...result });
    });

    app.post('/api/demo/reset', async (_request, reply) => {
      const result = await resetDemoState(container);
      return reply.code(200).send({ ok: true, ...result });
    });
  };
}
