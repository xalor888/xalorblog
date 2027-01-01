import pino from 'pino';
import { isProd, isTest } from './env.js';

export const logger = pino({
  level: isTest ? 'silent' : process.env.LOG_LEVEL || (isProd ? 'info' : 'debug'),
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers["x-pass"]',
      '*.password',
      '*.apiKey',
      '*.ai_api_key',
      '*.websearch_api_key',
      '*.imagesearch_api_key',
      '*.smtp_pass',
    ],
    censor: '[REDACTED]',
  },
  timestamp: pino.stdTimeFunctions.isoTime,
});
