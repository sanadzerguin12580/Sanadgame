import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { bearerFromHeader, verifyAccessToken } from '../lib/jwt';
import { unauthorized } from '../lib/errors';
import { getStore } from '../lib/store';

/** Require a valid access token for an active account. Sets `req.userId`. */
export const requireAuth: RequestHandler = (req: Request, _res: Response, next: NextFunction) => {
  void (async () => {
    try {
      const headerToken = bearerFromHeader(req.headers.authorization);
      const queryToken = typeof req.query.token === 'string' ? req.query.token : null;
      const token = headerToken ?? queryToken;
      if (!token) throw unauthorized('Authentication required');
      const payload = verifyAccessToken(token);
      // Deleted accounts are blocked immediately, even before the token expires.
      const disabled = await getStore().get(`user:disabled:${payload.sub}`);
      if (disabled !== null) throw unauthorized('Account is no longer active');
      req.userId = payload.sub;
      next();
    } catch (error) {
      next(error);
    }
  })();
};

/** Returns the authenticated user id or throws 401. */
export function userIdOf(req: Request): string {
  if (!req.userId) throw unauthorized('Authentication required');
  return req.userId;
}
