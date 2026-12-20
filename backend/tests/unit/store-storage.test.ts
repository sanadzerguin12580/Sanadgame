import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';
import { MemoryStore } from '../../src/lib/store';
import { LocalStorageDriver } from '../../src/lib/storage';

describe('MemoryStore', () => {
  it('stores, overwrites and deletes values with TTL support', async () => {
    jest.useFakeTimers();
    try {
      const store = new MemoryStore();
      await store.set('a', '1');
      await store.set('b', '2', 10);
      expect(await store.get('a')).toBe('1');
      expect(await store.get('b')).toBe('2');
      expect(await store.ttl('a')).toBe(-1);
      expect(await store.ttl('b')).toBeGreaterThan(0);
      expect(await store.ttl('missing')).toBe(-2);

      jest.advanceTimersByTime(11_000);
      expect(await store.get('a')).toBe('1');
      expect(await store.get('b')).toBeNull();

      await store.del('a');
      expect(await store.get('a')).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it('counts with incr and keeps the first expiry', async () => {
    const store = new MemoryStore();
    expect(await store.incr('counter')).toBe(1);
    await store.expire('counter', 30);
    expect(await store.incr('counter')).toBe(2);
    expect(await store.incr('counter')).toBe(3);
    expect(await store.get('counter')).toBe('3');
    expect(await store.ttl('counter')).toBeGreaterThan(0);
  });

  it('manages sets and expires them as a whole', async () => {
    jest.useFakeTimers();
    try {
      const store = new MemoryStore();
      await store.sadd('members', 'u1', 'u2');
      await store.sadd('members', 'u2', 'u3');
      expect((await store.smembers('members')).sort()).toEqual(['u1', 'u2', 'u3']);
      await store.expire('members', 5);
      await store.srem('members', 'u2');
      expect((await store.smembers('members')).sort()).toEqual(['u1', 'u3']);
      jest.advanceTimersByTime(6000);
      expect(await store.smembers('members')).toEqual([]);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('LocalStorageDriver', () => {
  let baseDir: string;
  let driver: LocalStorageDriver;

  beforeEach(async () => {
    baseDir = await fs.mkdtemp(path.join(os.tmpdir(), 'chat-storage-test-'));
    driver = new LocalStorageDriver(baseDir, 'signing-secret', 'http://localhost:4000/');
  });

  afterEach(async () => {
    await fs.rm(baseDir, { recursive: true, force: true });
  });

  it('writes, reads back and deletes files', async () => {
    await driver.put('chat/2026/01/photo.png', Buffer.from('hello'), 'image/png');
    const absolute = driver.resolvePath('chat/2026/01/photo.png');
    expect(await fs.readFile(absolute, 'utf8')).toBe('hello');
    await driver.delete('chat/2026/01/photo.png');
    await expect(fs.readFile(absolute, 'utf8')).rejects.toThrow();
    await expect(driver.delete('chat/2026/01/missing.png')).resolves.toBeUndefined();
  });

  it('creates signed URLs and rejects tampered or expired signatures', async () => {
    const url = new URL(await driver.signedUrl('avatars/u1.png', 60));
    expect(url.origin).toBe('http://localhost:4000');
    expect(url.pathname).toBe('/uploads/avatars/u1.png');
    const exp = Number(url.searchParams.get('exp'));
    const sig = url.searchParams.get('sig') ?? '';
    expect(driver.verifySignedRequest('avatars/u1.png', exp, sig)).toBe(true);
    expect(driver.verifySignedRequest('avatars/u2.png', exp, sig)).toBe(false);
    const flipped = `${sig.slice(0, -1)}${sig.endsWith('0') ? '1' : '0'}`;
    expect(driver.verifySignedRequest('avatars/u1.png', exp, flipped)).toBe(false);
    const expired = new URL(await driver.signedUrl('avatars/u1.png', -5));
    expect(driver.verifySignedRequest('avatars/u1.png', Number(expired.searchParams.get('exp')), expired.searchParams.get('sig') ?? '')).toBe(false);
  });

  it('blocks path traversal', () => {
    expect(() => driver.resolvePath('../../etc/passwd')).toThrow();
    expect(() => driver.resolvePath('/etc/passwd')).toThrow();
    expect(() => driver.resolvePath('a\\b')).toThrow();
  });
});
