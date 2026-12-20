import { createHmac } from 'crypto';
import { promises as fs } from 'fs';
import path from 'path';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { env } from '../config/env';
import { AppError } from './errors';
import { logger } from './logger';
import { safeEqualHex } from './crypto';

export interface StorageDriver {
  readonly name: 'local' | 's3';
  put(key: string, data: Buffer, contentType: string): Promise<void>;
  delete(key: string): Promise<void>;
  /** Time-limited URL that lets a client read the object. */
  signedUrl(key: string, ttlSeconds: number): Promise<string>;
}

export class LocalStorageDriver implements StorageDriver {
  readonly name = 'local' as const;
  private readonly baseDir: string;
  private readonly signingSecret: string;
  private readonly publicApiUrl: string;

  constructor(baseDir: string, signingSecret: string, publicApiUrl: string) {
    this.baseDir = path.resolve(baseDir);
    this.signingSecret = signingSecret;
    this.publicApiUrl = publicApiUrl.replace(/\/+$/, '');
  }

  resolvePath(key: string): string {
    if (key.startsWith('/') || key.includes('..') || key.includes('\\')) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid storage key');
    }
    const resolved = path.resolve(this.baseDir, key);
    if (!resolved.startsWith(this.baseDir + path.sep)) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid storage key');
    }
    return resolved;
  }

  private signature(key: string, expiresAt: number): string {
    return createHmac('sha256', this.signingSecret).update(`${key}:${expiresAt}`).digest('hex');
  }

  verifySignedRequest(key: string, expiresAt: number, signature: string): boolean {
    if (!Number.isFinite(expiresAt) || expiresAt * 1000 < Date.now()) return false;
    return safeEqualHex(this.signature(key, expiresAt), signature);
  }

  async put(key: string, data: Buffer): Promise<void> {
    const target = this.resolvePath(key);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, data);
  }

  async delete(key: string): Promise<void> {
    try {
      await fs.unlink(this.resolvePath(key));
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT') {
        logger.warn({ err: String(error) }, 'Failed to delete local media file');
      }
    }
  }

  async signedUrl(key: string, ttlSeconds: number): Promise<string> {
    const expiresAt = Math.floor(Date.now() / 1000) + ttlSeconds;
    const signature = this.signature(key, expiresAt);
    const encodedKey = key.split('/').map(encodeURIComponent).join('/');
    return `${this.publicApiUrl}/uploads/${encodedKey}?exp=${expiresAt}&sig=${signature}`;
  }
}

export class S3StorageDriver implements StorageDriver {
  readonly name = 's3' as const;
  private readonly internalClient: S3Client;
  private readonly signingClient: S3Client;
  private readonly bucket: string;

  constructor() {
    const { S3_REGION, S3_ACCESS_KEY, S3_SECRET_KEY, S3_BUCKET, S3_ENDPOINT, S3_PUBLIC_ENDPOINT, S3_FORCE_PATH_STYLE } = env;
    if (!S3_BUCKET || !S3_ACCESS_KEY || !S3_SECRET_KEY) {
      throw new Error('S3 storage requires S3_BUCKET, S3_ACCESS_KEY and S3_SECRET_KEY');
    }
    this.bucket = S3_BUCKET;
    const base = {
      region: S3_REGION,
      credentials: { accessKeyId: S3_ACCESS_KEY, secretAccessKey: S3_SECRET_KEY },
      forcePathStyle: S3_FORCE_PATH_STYLE ?? true,
    };
    this.internalClient = new S3Client({ ...base, ...(S3_ENDPOINT ? { endpoint: S3_ENDPOINT } : {}) });
    const publicEndpoint = S3_PUBLIC_ENDPOINT ?? S3_ENDPOINT;
    this.signingClient = new S3Client({ ...base, ...(publicEndpoint ? { endpoint: publicEndpoint } : {}) });
  }

  async put(key: string, data: Buffer, contentType: string): Promise<void> {
    await this.internalClient.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: data,
        ContentType: contentType,
        ContentDisposition: 'inline',
        CacheControl: 'private, max-age=3600',
      }),
    );
  }

  async delete(key: string): Promise<void> {
    await this.internalClient.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }

  async signedUrl(key: string, ttlSeconds: number): Promise<string> {
    return getSignedUrl(this.signingClient, new GetObjectCommand({ Bucket: this.bucket, Key: key }), {
      expiresIn: ttlSeconds,
    });
  }
}

let driver: StorageDriver | null = null;

export function getStorage(): StorageDriver {
  if (driver) return driver;
  if (env.STORAGE_DRIVER === 's3') {
    driver = new S3StorageDriver();
  } else {
    driver = new LocalStorageDriver(env.UPLOAD_DIR, env.JWT_REFRESH_SECRET, env.PUBLIC_API_URL);
  }
  return driver;
}

/** Replace the storage driver (tests). */
export function setStorage(next: StorageDriver): void {
  driver = next;
}
