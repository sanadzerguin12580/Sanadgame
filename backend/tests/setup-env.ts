import os from 'os';
import path from 'path';

// Environment for all Jest tests. Loaded before any application module.
process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'silent';
process.env.JWT_ACCESS_SECRET = 'test_access_secret_0123456789abcdef0123456789abcdef';
process.env.JWT_REFRESH_SECRET = 'test_refresh_secret_0123456789abcdef0123456789abcdef';
process.env.ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
process.env.ACCESS_TOKEN_TTL_SECONDS = '900';
process.env.REFRESH_TOKEN_TTL_DAYS = '30';
process.env.OTP_DEV_MODE = 'true';
process.env.SMS_PROVIDER = 'console';
process.env.STORAGE_DRIVER = 'local';
process.env.UPLOAD_DIR = path.join(os.tmpdir(), 'chat-backend-test-uploads');
process.env.PUBLIC_API_URL = 'http://localhost:4000';
process.env.GIF_PROVIDER = 'none';
process.env.CORS_ORIGINS = '*';
delete process.env.REDIS_URL;
delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
delete process.env.FIREBASE_SERVICE_ACCOUNT_FILE;

export const TEST_DB_PORT = 55433;
export const TEST_DB_NAME = 'chat_test';
process.env.DATABASE_URL = `postgresql://postgres:postgres@127.0.0.1:${TEST_DB_PORT}/${TEST_DB_NAME}?schema=public`;
