import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ quiet: true });

const boolFromString = z.preprocess((value) => {
  if (typeof value !== 'string') return value;
  const normalized = value.trim().toLowerCase();
  if (['true', '1', 'yes', 'on'].includes(normalized)) return true;
  if (['false', '0', 'no', 'off', ''].includes(normalized)) return false;
  return value;
}, z.boolean());

const optionalString = z.preprocess((value) => {
  if (typeof value === 'string' && value.trim() === '') return undefined;
  return value;
}, z.string().optional());

const DEFAULT_ACCESS_SECRET = 'dev_access_secret_change_me_0123456789abcdef';
const DEFAULT_REFRESH_SECRET = 'dev_refresh_secret_change_me_0123456789abcdef';

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    CORS_ORIGINS: z.string().default('*'),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

    DATABASE_URL: z.string().min(1).default('postgresql://chat:chat_password@localhost:5432/chat_app?schema=public'),
    REDIS_URL: optionalString,

    JWT_ACCESS_SECRET: z.string().min(16).default(DEFAULT_ACCESS_SECRET),
    JWT_REFRESH_SECRET: z.string().min(16).default(DEFAULT_REFRESH_SECRET),
    ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(86_400).default(900),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(30),
    ENCRYPTION_KEY: optionalString,

    OTP_DEV_MODE: boolFromString.optional(),
    SMS_PROVIDER: z.enum(['console', 'twilio', 'vonage']).default('console'),
    TWILIO_ACCOUNT_SID: optionalString,
    TWILIO_AUTH_TOKEN: optionalString,
    TWILIO_FROM: optionalString,
    VONAGE_API_KEY: optionalString,
    VONAGE_API_SECRET: optionalString,
    VONAGE_FROM: optionalString,

    STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
    UPLOAD_DIR: z.string().default('./uploads'),
    PUBLIC_API_URL: z.string().url().default('http://localhost:4000'),
    MEDIA_URL_TTL_SECONDS: z.coerce.number().int().min(30).max(86_400).default(600),
    S3_ENDPOINT: optionalString,
    S3_PUBLIC_ENDPOINT: optionalString,
    S3_REGION: z.string().default('us-east-1'),
    S3_BUCKET: optionalString,
    S3_ACCESS_KEY: optionalString,
    S3_SECRET_KEY: optionalString,
    S3_FORCE_PATH_STYLE: boolFromString.optional(),

    FIREBASE_SERVICE_ACCOUNT_JSON: optionalString,
    FIREBASE_SERVICE_ACCOUNT_FILE: optionalString,

    GIF_PROVIDER: z.enum(['none', 'tenor', 'giphy']).default('none'),
    TENOR_API_KEY: optionalString,
    GIPHY_API_KEY: optionalString,

    SENTRY_DSN: optionalString,
  })
  .superRefine((value, ctx) => {
    if (value.NODE_ENV !== 'production') return;
    const problems: string[] = [];
    if (value.JWT_ACCESS_SECRET === DEFAULT_ACCESS_SECRET) problems.push('JWT_ACCESS_SECRET must be set in production');
    if (value.JWT_REFRESH_SECRET === DEFAULT_REFRESH_SECRET) problems.push('JWT_REFRESH_SECRET must be set in production');
    if (!value.ENCRYPTION_KEY || !/^[0-9a-fA-F]{64}$/.test(value.ENCRYPTION_KEY)) {
      problems.push('ENCRYPTION_KEY must be 64 hex characters (32 bytes) in production');
    }
    if (value.OTP_DEV_MODE === true) problems.push('OTP_DEV_MODE must be false in production');
    if (value.SMS_PROVIDER === 'console') problems.push('SMS_PROVIDER must be twilio or vonage in production');
    if (value.STORAGE_DRIVER === 's3') {
      if (!value.S3_BUCKET || !value.S3_ACCESS_KEY || !value.S3_SECRET_KEY) {
        problems.push('S3_BUCKET, S3_ACCESS_KEY and S3_SECRET_KEY are required when STORAGE_DRIVER=s3');
      }
    }
    for (const problem of problems) ctx.addIssue({ code: z.ZodIssueCode.custom, message: problem });
  });

export type AppEnv = z.infer<typeof envSchema>;

function loadEnv(): AppEnv {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const details = parsed.error.issues.map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`).join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  const value = parsed.data;
  if (value.OTP_DEV_MODE === undefined) {
    value.OTP_DEV_MODE = value.NODE_ENV !== 'production';
  }
  if (value.S3_FORCE_PATH_STYLE === undefined) {
    value.S3_FORCE_PATH_STYLE = true;
  }
  if (!value.S3_PUBLIC_ENDPOINT) {
    value.S3_PUBLIC_ENDPOINT = value.S3_ENDPOINT;
  }
  return value;
}

export const env: AppEnv = loadEnv();

export const isProduction = env.NODE_ENV === 'production';
export const isTest = env.NODE_ENV === 'test';

export function corsOrigins(): string[] | '*' {
  if (env.CORS_ORIGINS.trim() === '*') return '*';
  return env.CORS_ORIGINS.split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
}
