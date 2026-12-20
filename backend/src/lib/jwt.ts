import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { unauthorized } from './errors';

const ISSUER = 'chat-backend';
const AUDIENCE = 'chat-mobile';

export interface AccessTokenPayload {
  sub: string;
  iat: number;
  exp: number;
}

export function signAccessToken(userId: string): { token: string; expiresAt: Date } {
  const expiresInSeconds = env.ACCESS_TOKEN_TTL_SECONDS;
  const token = jwt.sign({}, env.JWT_ACCESS_SECRET, {
    subject: userId,
    expiresIn: expiresInSeconds,
    issuer: ISSUER,
    audience: AUDIENCE,
    algorithm: 'HS256',
  });
  return { token, expiresAt: new Date(Date.now() + expiresInSeconds * 1000) };
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  try {
    const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET, {
      issuer: ISSUER,
      audience: AUDIENCE,
      algorithms: ['HS256'],
    });
    if (typeof decoded === 'string' || typeof decoded.sub !== 'string') {
      throw unauthorized('Invalid token');
    }
    return { sub: decoded.sub, iat: decoded.iat ?? 0, exp: decoded.exp ?? 0 };
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) {
      throw unauthorized('Access token expired', 'TOKEN_EXPIRED');
    }
    if (error instanceof jwt.JsonWebTokenError) {
      throw unauthorized('Invalid access token');
    }
    throw error;
  }
}

/** Extract a bearer token from an Authorization header value. */
export function bearerFromHeader(header: string | undefined): string | null {
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : null;
}
