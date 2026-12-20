import type { ApiErrorCode } from '@chat/shared';

export class AppError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;
  readonly details?: unknown;

  constructor(status: number, code: ApiErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (code: ApiErrorCode, message: string, details?: unknown): AppError =>
  new AppError(400, code, message, details);

export const unauthorized = (message = 'Authentication required', code: ApiErrorCode = 'UNAUTHORIZED'): AppError =>
  new AppError(401, code, message);

export const forbidden = (message = 'You are not allowed to do this'): AppError =>
  new AppError(403, 'FORBIDDEN', message);

export const notFound = (message = 'Resource not found'): AppError => new AppError(404, 'NOT_FOUND', message);

export const conflict = (message: string, code: ApiErrorCode = 'CONFLICT'): AppError => new AppError(409, code, message);

export const tooManyRequests = (message = 'Too many requests. Try again later.'): AppError =>
  new AppError(429, 'RATE_LIMITED', message);

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
