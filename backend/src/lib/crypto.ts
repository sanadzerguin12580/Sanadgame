import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from 'crypto';
import { env, isProduction } from '../config/env';

const ALGORITHM = 'aes-256-gcm';
const VERSION = 'v1';

function deriveEncryptionKey(): Buffer {
  const raw = env.ENCRYPTION_KEY;
  if (raw && /^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, 'hex');
  }
  // Development / test fallback. Production refuses to boot without a proper key.
  return createHash('sha256').update(raw ?? 'chat-dev-encryption-key').digest();
}

const KEY: Buffer = deriveEncryptionKey();

if (isProduction && !env.ENCRYPTION_KEY) {
  throw new Error('ENCRYPTION_KEY is required in production');
}

/**
 * Encrypt a JSON-serializable value with AES-256-GCM.
 * Output format: v1.<iv>.<authTag>.<ciphertext> (base64url parts).
 */
export function encryptJson(value: unknown): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, KEY, iv);
  const plaintext = Buffer.from(JSON.stringify(value), 'utf8');
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString('base64url'), tag.toString('base64url'), ciphertext.toString('base64url')].join('.');
}

/** Decrypt a value produced by {@link encryptJson}. */
export function decryptJson<T>(payload: string): T {
  const parts = payload.split('.');
  if (parts.length !== 4 || parts[0] !== VERSION) {
    throw new Error('Unsupported ciphertext format');
  }
  const iv = Buffer.from(parts[1], 'base64url');
  const tag = Buffer.from(parts[2], 'base64url');
  const ciphertext = Buffer.from(parts[3], 'base64url');
  const decipher = createDecipheriv(ALGORITHM, KEY, iv);
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return JSON.parse(plaintext.toString('utf8')) as T;
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function hmacHex(secret: string, value: string): string {
  return createHmac('sha256', secret).update(value).digest('hex');
}

export function safeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  const bufferA = Buffer.from(a, 'utf8');
  const bufferB = Buffer.from(b, 'utf8');
  return timingSafeEqual(bufferA, bufferB);
}

/** Generate a numeric OTP code using a cryptographically secure RNG. */
export function generateOtp(length: number): string {
  let code = '';
  for (let index = 0; index < length; index += 1) {
    code += randomInt(0, 10).toString();
  }
  return code;
}

export function randomToken(bytes = 48): string {
  return randomBytes(bytes).toString('hex');
}
