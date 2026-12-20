import jwt from 'jsonwebtoken';
import { decryptJson, encryptJson, generateOtp, randomToken, safeEqualHex, sha256Hex } from '../../src/lib/crypto';
import { bearerFromHeader, signAccessToken, verifyAccessToken } from '../../src/lib/jwt';
import { AppError } from '../../src/lib/errors';

describe('payload encryption (AES-256-GCM)', () => {
  it('round-trips objects and unicode', () => {
    const value = { text: 'Salam 👋 مرحبا', nested: { count: 3, list: [1, 2, 3] } };
    const encrypted = encryptJson(value);
    expect(encrypted.startsWith('v1.')).toBe(true);
    expect(encrypted).not.toContain('Salam');
    expect(decryptJson(encrypted)).toEqual(value);
  });

  it('uses a fresh IV for every encryption', () => {
    const first = encryptJson({ text: 'same' });
    const second = encryptJson({ text: 'same' });
    expect(first).not.toBe(second);
    expect(decryptJson(first)).toEqual(decryptJson(second));
  });

  it('rejects tampered ciphertext, tags and malformed payloads', () => {
    const encrypted = encryptJson({ text: 'secret' });
    const parts = encrypted.split('.');
    const tampered = [...parts];
    tampered[3] = `${parts[3]?.slice(0, -2)}AA`;
    expect(() => decryptJson(tampered.join('.'))).toThrow();
    expect(() => decryptJson('v1.bad.bad.bad')).toThrow();
    expect(() => decryptJson('plain text')).toThrow();
  });
});

describe('hash and random helpers', () => {
  it('produces stable sha256 digests and compares them safely', () => {
    const digest = sha256Hex('hello');
    expect(digest).toBe(sha256Hex('hello'));
    expect(digest).toHaveLength(64);
    expect(safeEqualHex(digest, sha256Hex('hello'))).toBe(true);
    expect(safeEqualHex(digest, sha256Hex('hello!'))).toBe(false);
    expect(safeEqualHex('abc', 'abcd')).toBe(false);
  });

  it('generates numeric OTP codes of the requested length', () => {
    for (let index = 0; index < 20; index += 1) {
      const code = generateOtp(6);
      expect(code).toMatch(/^\d{6}$/);
    }
    expect(generateOtp(4)).toHaveLength(4);
  });

  it('generates long random tokens', () => {
    const a = randomToken();
    const b = randomToken();
    expect(a).toHaveLength(96);
    expect(a).not.toBe(b);
  });
});

describe('access tokens', () => {
  it('signs and verifies a token', () => {
    const { token, expiresAt } = signAccessToken('user-1');
    const payload = verifyAccessToken(token);
    expect(payload.sub).toBe('user-1');
    expect(expiresAt.getTime()).toBeGreaterThan(Date.now());
  });

  it('reports expired tokens with TOKEN_EXPIRED', () => {
    const expired = jwt.sign({}, process.env.JWT_ACCESS_SECRET as string, {
      subject: 'user-1',
      expiresIn: -10,
      issuer: 'chat-backend',
      audience: 'chat-mobile',
    });
    try {
      verifyAccessToken(expired);
      throw new Error('should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).code).toBe('TOKEN_EXPIRED');
      expect((error as AppError).status).toBe(401);
    }
  });

  it('rejects tokens signed with another secret or wrong audience', () => {
    const forged = jwt.sign({}, 'another-secret-another-secret-123456', { subject: 'user-1', expiresIn: 600, issuer: 'chat-backend', audience: 'chat-mobile' });
    const wrongAudience = jwt.sign({}, process.env.JWT_ACCESS_SECRET as string, { subject: 'user-1', expiresIn: 600, issuer: 'chat-backend', audience: 'someone-else' });
    for (const token of [forged, wrongAudience, 'not-a-jwt']) {
      try {
        verifyAccessToken(token);
        throw new Error('should have thrown');
      } catch (error) {
        expect((error as AppError).code).toBe('UNAUTHORIZED');
      }
    }
  });

  it('extracts bearer tokens from headers', () => {
    expect(bearerFromHeader('Bearer abc.def.ghi')).toBe('abc.def.ghi');
    expect(bearerFromHeader('bearer  token ')).toBe('token');
    expect(bearerFromHeader('Basic abc')).toBeNull();
    expect(bearerFromHeader(undefined)).toBeNull();
  });
});
