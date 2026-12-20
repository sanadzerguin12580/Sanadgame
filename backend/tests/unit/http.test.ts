import express from 'express';
import request from 'supertest';
import { rateLimit } from '../../src/lib/rateLimit';
import { MemoryStore, setStore } from '../../src/lib/store';
import { errorHandler } from '../../src/app';
import { asyncHandler } from '../../src/lib/http';
import { AppError } from '../../src/lib/errors';
import { searchGifs } from '../../src/lib/gif';
import { createSmsProvider } from '../../src/lib/sms';
import { maskPhone } from '../../src/lib/sms';

describe('rateLimit middleware', () => {
  beforeEach(() => {
    setStore(new MemoryStore());
  });

  it('allows requests up to the limit and returns 429 afterwards', async () => {
    const app = express();
    app.get('/limited', rateLimit({ name: 'test', windowSeconds: 60, max: 2 }), (_req, res) => {
      res.json({ ok: true });
    });
    app.use(errorHandler);

    const first = await request(app).get('/limited');
    expect(first.status).toBe(200);
    expect(first.headers['x-ratelimit-remaining']).toBe('1');
    expect((await request(app).get('/limited')).status).toBe(200);

    const blocked = await request(app).get('/limited');
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('keys limits per user when a key function is given', async () => {
    const app = express();
    app.get('/limited', rateLimit({ name: 'per-user', windowSeconds: 60, max: 1, key: (req) => String(req.query.user ?? 'anon') }), (_req, res) => {
      res.json({ ok: true });
    });
    app.use(errorHandler);
    expect((await request(app).get('/limited?user=a')).status).toBe(200);
    expect((await request(app).get('/limited?user=a')).status).toBe(429);
    expect((await request(app).get('/limited?user=b')).status).toBe(200);
  });
});

describe('errorHandler', () => {
  it('formats AppError, unknown errors and async throws consistently', async () => {
    const app = express();
    app.get('/app-error', () => {
      throw new AppError(403, 'FORBIDDEN', 'Nope');
    });
    app.get('/boom', asyncHandler(async () => {
      throw new Error('secret internal detail');
    }));
    app.use(errorHandler);

    const forbidden = await request(app).get('/app-error');
    expect(forbidden.status).toBe(403);
    expect(forbidden.body).toEqual({ error: { code: 'FORBIDDEN', message: 'Nope' } });

    const boom = await request(app).get('/boom');
    expect(boom.status).toBe(500);
    expect(boom.body.error.code).toBe('INTERNAL_ERROR');
    expect(JSON.stringify(boom.body)).not.toContain('secret internal detail');
  });
});

describe('GIF provider abstraction', () => {
  it('fails with PROVIDER_UNAVAILABLE when no provider is configured', async () => {
    await expect(searchGifs('cat', 10, null)).rejects.toMatchObject({ code: 'PROVIDER_UNAVAILABLE', status: 503 });
  });
});

describe('SMS provider abstraction', () => {
  it('uses the console provider in development', () => {
    const provider = createSmsProvider();
    expect(provider.name).toBe('console');
    expect(maskPhone('+213555123456')).toBe('+213*****56');
    expect(maskPhone('+213')).toBe('*****');
  });
});
