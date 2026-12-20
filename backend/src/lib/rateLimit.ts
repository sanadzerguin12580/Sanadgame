import type { Request, RequestHandler, Response } from 'express';
import { tooManyRequests } from './errors';
import { clientIp, asyncHandler } from './http';
import { getStore } from './store';

export interface RateLimitOptions {
  name: string;
  windowSeconds: number;
  max: number;
  key?: (req: Request) => string;
  message?: string;
}

/**
 * Fixed-window rate limiter. Uses `incr` + `expire` on the shared store, so it
 * works across several backend instances when Redis is configured.
 */
export function rateLimit(options: RateLimitOptions): RequestHandler {
  return asyncHandler(async (req: Request, res: Response, next) => {
    const store = getStore();
    const identity = options.key ? options.key(req) : clientIp(req);
    const key = `rl:${options.name}:${identity}`;
    const count = await store.incr(key);
    if (count === 1) await store.expire(key, options.windowSeconds);
    const ttl = Math.max(1, await store.ttl(key));
    res.setHeader('X-RateLimit-Limit', String(options.max));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, options.max - count)));
    if (count > options.max) {
      res.setHeader('Retry-After', String(ttl));
      throw tooManyRequests(options.message ?? 'Too many requests. Try again later.');
    }
    next();
  });
}
