import Redis from 'ioredis';
import { env } from '../config/env';
import { logger } from './logger';

/**
 * Small key/value abstraction backed by Redis in production and by an
 * in-memory map when REDIS_URL is not configured (local development, tests).
 */
export interface KeyValueStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds?: number): Promise<void>;
  del(...keys: string[]): Promise<void>;
  incr(key: string): Promise<number>;
  expire(key: string, ttlSeconds: number): Promise<void>;
  ttl(key: string): Promise<number>;
  sadd(key: string, ...members: string[]): Promise<void>;
  srem(key: string, ...members: string[]): Promise<void>;
  smembers(key: string): Promise<string[]>;
  close(): Promise<void>;
}

export class MemoryStore implements KeyValueStore {
  private readonly values = new Map<string, { value: string; expiresAt: number | null }>();
  private readonly sets = new Map<string, { members: Set<string>; expiresAt: number | null }>();

  private static isExpired(expiresAt: number | null): boolean {
    return expiresAt !== null && expiresAt <= Date.now();
  }

  private pruneKey(key: string): void {
    const entry = this.values.get(key);
    if (entry && MemoryStore.isExpired(entry.expiresAt)) this.values.delete(key);
    const set = this.sets.get(key);
    if (set && MemoryStore.isExpired(set.expiresAt)) this.sets.delete(key);
  }

  async get(key: string): Promise<string | null> {
    this.pruneKey(key);
    return this.values.get(key)?.value ?? null;
  }

  async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
    this.values.set(key, { value, expiresAt: ttlSeconds ? Date.now() + ttlSeconds * 1000 : null });
  }

  async del(...keys: string[]): Promise<void> {
    for (const key of keys) {
      this.values.delete(key);
      this.sets.delete(key);
    }
  }

  async incr(key: string): Promise<number> {
    this.pruneKey(key);
    const entry = this.values.get(key);
    const next = (entry ? Number.parseInt(entry.value, 10) || 0 : 0) + 1;
    this.values.set(key, { value: String(next), expiresAt: entry?.expiresAt ?? Date.now() + 3600 * 1000 });
    return next;
  }

  async expire(key: string, ttlSeconds: number): Promise<void> {
    const expiresAt = Date.now() + ttlSeconds * 1000;
    const entry = this.values.get(key);
    if (entry) entry.expiresAt = expiresAt;
    const set = this.sets.get(key);
    if (set) set.expiresAt = expiresAt;
  }

  async ttl(key: string): Promise<number> {
    this.pruneKey(key);
    const entry = this.values.get(key) ?? this.sets.get(key);
    if (!entry) return -2;
    if (entry.expiresAt === null) return -1;
    return Math.max(0, Math.ceil((entry.expiresAt - Date.now()) / 1000));
  }

  async sadd(key: string, ...members: string[]): Promise<void> {
    this.pruneKey(key);
    const existing = this.sets.get(key);
    const set = existing ? existing.members : new Set<string>();
    for (const member of members) set.add(member);
    this.sets.set(key, { members: set, expiresAt: existing?.expiresAt ?? null });
  }

  async srem(key: string, ...members: string[]): Promise<void> {
    this.pruneKey(key);
    const existing = this.sets.get(key);
    if (!existing) return;
    for (const member of members) existing.members.delete(member);
    if (existing.members.size === 0) this.sets.delete(key);
  }

  async smembers(key: string): Promise<string[]> {
    this.pruneKey(key);
    return Array.from(this.sets.get(key)?.members ?? []);
  }

  async close(): Promise<void> {
    this.values.clear();
    this.sets.clear();
  }
}

export class RedisStore implements KeyValueStore {
  constructor(private readonly client: Redis) {}

  async get(key: string): Promise<string | null> {
    return this.client.get(key);
  }

  async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
    if (ttlSeconds) {
      await this.client.set(key, value, 'EX', ttlSeconds);
    } else {
      await this.client.set(key, value);
    }
  }

  async del(...keys: string[]): Promise<void> {
    if (keys.length > 0) await this.client.del(...keys);
  }

  async incr(key: string): Promise<number> {
    const count = await this.client.incr(key);
    if (count === 1) await this.client.expire(key, 3600);
    return count;
  }

  async expire(key: string, ttlSeconds: number): Promise<void> {
    await this.client.expire(key, ttlSeconds);
  }

  async ttl(key: string): Promise<number> {
    return this.client.ttl(key);
  }

  async sadd(key: string, ...members: string[]): Promise<void> {
    if (members.length > 0) await this.client.sadd(key, ...members);
  }

  async srem(key: string, ...members: string[]): Promise<void> {
    if (members.length > 0) await this.client.srem(key, ...members);
  }

  async smembers(key: string): Promise<string[]> {
    return this.client.smembers(key);
  }

  async close(): Promise<void> {
    await this.client.quit();
  }
}

let storeInstance: KeyValueStore | null = null;

export function getStore(): KeyValueStore {
  if (storeInstance) return storeInstance;
  if (env.REDIS_URL && env.NODE_ENV !== 'test') {
    const client = new Redis(env.REDIS_URL, {
      maxRetriesPerRequest: 2,
      enableOfflineQueue: false,
      lazyConnect: false,
      retryStrategy: (times: number) => Math.min(times * 200, 2000),
    });
    client.on('error', (error: Error) => {
      logger.warn({ err: error.message }, 'Redis connection error');
    });
    storeInstance = new RedisStore(client);
  } else {
    storeInstance = new MemoryStore();
  }
  return storeInstance;
}

/** Replace the store (used by tests). */
export function setStore(store: KeyValueStore): void {
  storeInstance = store;
}

export async function closeStore(): Promise<void> {
  if (storeInstance) {
    await storeInstance.close();
    storeInstance = null;
  }
}
