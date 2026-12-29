import pino from 'pino';
import { env } from '../config/env.js';

export const logger = pino({
  level: env.NODE_ENV === 'production' ? 'info' : 'debug',
  redact: {
    paths: [
      '*.apiToken',
      '*.apiKey',
      '*.secret',
      'req.headers.authorization',
      'req.headers.api_access_token',
      'req.headers["x-chatwoot-signature"]',
      'req.headers["x-jnt-signature"]',
      'req.headers["x-easyorders-signature"]',
    ],
    remove: true,
  },
  ...(env.NODE_ENV !== 'production'
    ? {
        transport: {
          target: 'pino-pretty',
          options: {
            colorize: true,
            translateTime: 'SYS:HH:MM:ss',
            ignore: 'pid,hostname',
          },
        },
      }
    : {}),
});
