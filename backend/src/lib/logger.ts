import pino from 'pino';
import { env, isTest } from '../config/env';

/**
 * Structured JSON logger. Sensitive fields are redacted so tokens, OTP codes
 * and authorization headers never reach the log output.
 */
export const logger = pino({
  level: isTest ? 'silent' : env.LOG_LEVEL,
  base: { service: 'chat-backend', env: env.NODE_ENV },
  timestamp: pino.stdTimeFunctions.isoTime,
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'headers.authorization',
      'authorization',
      'password',
      'code',
      'otp',
      'token',
      'accessToken',
      'refreshToken',
      '*.token',
      '*.accessToken',
      '*.refreshToken',
      '*.code',
      '*.otp',
      '*.authorization',
      'req.body.code',
      'req.body.refreshToken',
      'req.body.token',
      'body.code',
      'body.refreshToken',
    ],
    censor: '[redacted]',
  },
});

export type Logger = pino.Logger;
