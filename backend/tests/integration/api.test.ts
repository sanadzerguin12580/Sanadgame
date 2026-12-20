import { execFileSync, spawn, type ChildProcess } from 'child_process';
import { promises as fs } from 'fs';
import http, { type Server } from 'http';
import os from 'os';
import path from 'path';
import type { Express } from 'express';
import request from 'supertest';
import { io as createClient, type Socket } from 'socket.io-client';
import type {
  Ack,
  AuthResponse,
  CallDTO,
  ChatDTO,
  GifSearchResponse,
  MediaUploadResponse,
  MessageDTO,
  OtpRequestResponse,
  ServerToClientEvents,
  ClientToServerEvents,
  StoryDTO,
  StoryGroupDTO,
  StickerDTO,
  StickerPackDTO,
  UserDTO,
} from '@chat/shared';
import type { AppServer } from '../../src/realtime/bus';

jest.setTimeout(120_000);

type ClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

const DB_PORT = 55433;
const DB_NAME = 'chat_test';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

describe('Chat backend integration (REST + Socket.IO + PostgreSQL)', () => {
  let pgProcess: ChildProcess | null = null;
  let pgDataDir = '';
  let server: Server;
  let io: AppServer;
  let baseUrl = '';
  const sockets: ClientSocket[] = [];

  interface Account {
    token: string;
    refresh: string;
    userId: string;
    phone: string;
    socket?: ClientSocket;
  }
  let amina: Account;
  let yacine: Account;
  let sara: Account;
  let karim: Account;

  let privateChatId = '';
  let groupChatId = '';
  let firstTextMessageId = '';
  let chatImageMediaId = '';

  const auth = (account: Account): { Authorization: string } => ({ Authorization: `Bearer ${account.token}` });

  async function login(phone: string, name: string): Promise<Account> {
    const otp = await request(server).post('/api/auth/otp/request').send({ phone });
    expect(otp.status).toBe(200);
    const otpBody = otp.body as OtpRequestResponse;
    expect(otpBody.devCode).toMatch(/^\d{6}$/);
    const verified = await request(server).post('/api/auth/otp/verify').send({ phone, code: otpBody.devCode, deviceInfo: 'jest' });
    expect(verified.status).toBe(200);
    const body = verified.body as AuthResponse;
    const patched = await request(server).patch('/api/users/me').set('Authorization', `Bearer ${body.accessToken}`).send({ name });
    expect(patched.status).toBe(200);
    return { token: body.accessToken, refresh: body.refreshToken, userId: body.user.id, phone };
  }

  async function connectSocket(account: Account): Promise<ClientSocket> {
    const socket: ClientSocket = createClient<ServerToClientEvents, ClientToServerEvents>(baseUrl, {
      auth: { token: account.token },
      transports: ['websocket'],
      reconnection: false,
      forceNew: true,
    });
    sockets.push(socket);
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('socket connect timeout')), 5000);
      socket.on('connect', () => {
        clearTimeout(timer);
        resolve();
      });
      socket.on('connect_error', (error) => {
        clearTimeout(timer);
        reject(new Error(error.message));
      });
    });
    account.socket = socket;
    return socket;
  }

  function once<E extends keyof ServerToClientEvents>(socket: ClientSocket, event: E, timeoutMs = 5000): Promise<Parameters<ServerToClientEvents[E]>[0]> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        socket.off(event, handler as never);
        reject(new Error(`Timed out waiting for ${String(event)}`));
      }, timeoutMs);
      const handler = (...args: Parameters<ServerToClientEvents[E]>): void => {
        clearTimeout(timer);
        socket.off(event, handler as never);
        resolve(args[0]);
      };
      socket.on(event, handler as never);
    });
  }

  function onceWhere<E extends keyof ServerToClientEvents>(
    socket: ClientSocket,
    event: E,
    predicate: (payload: Parameters<ServerToClientEvents[E]>[0]) => boolean,
    timeoutMs = 5000,
  ): Promise<Parameters<ServerToClientEvents[E]>[0]> {
    type Payload = Parameters<ServerToClientEvents[E]>[0];
    let timer: NodeJS.Timeout;
    let resolveFn: (payload: Payload) => void = () => undefined;
    const handler = (payload: Payload): void => {
      if (!predicate(payload)) return;
      clearTimeout(timer);
      socket.off(event, handler as never);
      resolveFn(payload);
    };
    return new Promise<Payload>((resolve, reject) => {
      resolveFn = resolve;
      timer = setTimeout(() => {
        socket.off(event, handler as never);
        reject(new Error(`Timed out waiting for ${String(event)}`));
      }, timeoutMs);
      socket.on(event, handler as never);
    });
  }

  beforeAll(async () => {
    pgDataDir = path.join(os.tmpdir(), `chat-pg-${process.pid}-${Date.now()}`);
    await startPostgres(pgDataDir);
    process.env.DATABASE_URL = `postgresql://postgres:postgres@127.0.0.1:${DB_PORT}/${DB_NAME}?schema=public`;

    execFileSync('npx', ['prisma', 'db', 'push', '--skip-generate', '--accept-data-loss'], {
      cwd: path.resolve(__dirname, '../..'),
      env: process.env,
      stdio: 'ignore',
    });

    const { createApp } = await import('../../src/app');
    const { initSocket } = await import('../../src/realtime/socket');
    const { setStore, MemoryStore } = await import('../../src/lib/store');
    setStore(new MemoryStore());

    server = http.createServer(createApp() as Express);
    io = initSocket(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Server did not bind to a port');
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    for (const socket of sockets) socket.disconnect();
    try {
      const { setIo } = await import('../../src/realtime/bus');
      setIo(null);
      if (io) io.close();
      if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
      const { prisma } = await import('../../src/lib/prisma');
      await prisma.$disconnect();
    } catch {
      // ignore cleanup errors when beforeAll failed
    }
    if (pgProcess) {
      const exited = new Promise<void>((resolve) => pgProcess?.once('exit', () => resolve()));
      pgProcess.kill('SIGTERM');
      await Promise.race([exited, new Promise<void>((resolve) => setTimeout(resolve, 8000))]);
      pgProcess = null;
    }
    if (pgDataDir) await fs.rm(pgDataDir, { recursive: true, force: true }).catch(() => undefined);
  });

  async function startPostgres(dataDir: string): Promise<void> {
    const script = path.resolve(__dirname, '../helpers/pg-server.mjs');
    pgProcess = spawn(process.execPath, [script, dataDir, String(DB_PORT), DB_NAME], { stdio: ['ignore', 'pipe', 'pipe'] });
    await new Promise<void>((resolve, reject) => {
      let output = '';
      const timer = setTimeout(() => reject(new Error(`PostgreSQL did not start in time: ${output.slice(-600)}`)), 90_000);
      const onData = (chunk: Buffer): void => {
        output += chunk.toString();
        if (output.includes('PG_READY')) {
          clearTimeout(timer);
          resolve();
        }
      };
      pgProcess?.stdout?.on('data', onData);
      pgProcess?.stderr?.on('data', onData);
      pgProcess?.once('exit', (code) => {
        clearTimeout(timer);
        reject(new Error(`PostgreSQL helper exited early (${code}): ${output.slice(-600)}`));
      });
    });
  }

  it('answers the health check', async () => {
    const res = await request(server).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
  });

  it('serves the OpenAPI document', async () => {
    const res = await request(server).get('/api/openapi.json');
    expect(res.status).toBe(200);
    expect(res.body.openapi).toBe('3.0.3');
    expect(Object.keys(res.body.paths).length).toBeGreaterThan(40);
  });

  describe('authentication', () => {
    it('rejects invalid phone numbers and unknown routes', async () => {
      expect((await request(server).post('/api/auth/otp/request').send({ phone: '123' })).status).toBe(400);
      const missing = await request(server).get('/api/does-not-exist');
      expect(missing.status).toBe(404);
      expect(missing.body.error.code).toBe('NOT_FOUND');
    });

    it('enforces the resend cooldown per phone', async () => {
      const first = await request(server).post('/api/auth/otp/request').send({ phone: '+213555100099' });
      expect(first.status).toBe(200);
      const second = await request(server).post('/api/auth/otp/request').send({ phone: '+213555100099' });
      expect(second.status).toBe(429);
      expect(second.body.error.code).toBe('OTP_RESEND_TOO_SOON');
    });

    it('signs in Amina, Yacine, Sara and Karim with OTP', async () => {
      amina = await login('+213555100001', 'Amina');
      yacine = await login('+213555100002', 'Yacine');
      sara = await login('+213555100003', 'Sara');
      karim = await login('+213555100004', 'Karim');
      expect(new Set([amina.userId, yacine.userId, sara.userId, karim.userId]).size).toBe(4);
    });

    it('rejects a wrong OTP code and still accepts the right one', async () => {
      const otp = await request(server).post('/api/auth/otp/request').send({ phone: '+213555100005' });
      const wrong = await request(server).post('/api/auth/otp/verify').send({ phone: '+213555100005', code: '000000' === otp.body.devCode ? '111111' : '000000' });
      expect(wrong.status).toBe(400);
      expect(wrong.body.error.code).toBe('OTP_INVALID');
      const right = await request(server).post('/api/auth/otp/verify').send({ phone: '+213555100005', code: otp.body.devCode });
      expect(right.status).toBe(200);
      expect(right.body.isNewUser).toBe(true);
    });

    it('locks an OTP after too many wrong attempts', async () => {
      const otp = await request(server).post('/api/auth/otp/request').send({ phone: '+213555100006' });
      const wrongCode = otp.body.devCode === '000000' ? '111111' : '000000';
      for (let attempt = 0; attempt < 4; attempt += 1) {
        const res = await request(server).post('/api/auth/otp/verify').send({ phone: '+213555100006', code: wrongCode });
        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe('OTP_INVALID');
      }
      const fifth = await request(server).post('/api/auth/otp/verify').send({ phone: '+213555100006', code: wrongCode });
      expect(fifth.status).toBe(400);
      expect(fifth.body.error.code).toBe('OTP_TOO_MANY_ATTEMPTS');
      const correct = await request(server).post('/api/auth/otp/verify').send({ phone: '+213555100006', code: otp.body.devCode });
      expect(correct.status).toBe(400);
      expect(correct.body.error.code).toBe('OTP_EXPIRED');
    });

    it('rejects unauthenticated and forged requests', async () => {
      expect((await request(server).get('/api/users/me')).status).toBe(401);
      const forged = await request(server).get('/api/users/me').set('Authorization', 'Bearer not.a.token');
      expect(forged.status).toBe(401);
      expect(forged.body.error.code).toBe('UNAUTHORIZED');
      const categories = await request(server).get('/api/chats').set('Authorization', 'Bearer abc.def.ghi');
      expect(categories.status).toBe(401);
    });

    it('rotates refresh tokens and detects reuse (revoking the token family)', async () => {
      const phone = '+213555100095';
      const otp = await request(server).post('/api/auth/otp/request').send({ phone });
      const session = (await request(server).post('/api/auth/otp/verify').send({ phone, code: otp.body.devCode })).body as AuthResponse;
      const oldRefresh = session.refreshToken;

      const rotated = await request(server).post('/api/auth/refresh').send({ refreshToken: oldRefresh });
      expect(rotated.status).toBe(200);
      const next = rotated.body as AuthResponse;
      expect(next.refreshToken).not.toBe(oldRefresh);
      expect((await request(server).get('/api/users/me').set('Authorization', `Bearer ${next.accessToken}`)).status).toBe(200);

      // Reusing the previous refresh token must fail and revoke the whole family.
      const reuse = await request(server).post('/api/auth/refresh').send({ refreshToken: oldRefresh });
      expect(reuse.status).toBe(401);
      const afterReuse = await request(server).post('/api/auth/refresh').send({ refreshToken: next.refreshToken });
      expect(afterReuse.status).toBe(401);
    });

    it('returns my profile and updates profile, privacy and settings', async () => {
      const me = await request(server).get('/api/users/me').set(auth(amina));
      expect(me.status).toBe(200);
      const user = me.body.user as UserDTO;
      expect(user.name).toBe('Amina');
      expect(user.settings.language).toBe('ar');

      const updated = await request(server).patch('/api/users/me').set(auth(amina)).send({
        bio: 'Hello from Algiers',
        lastSeenPrivacy: 'EVERYBODY',
        settings: { language: 'ar', theme: 'dark', showPreview: false },
      });
      expect(updated.status).toBe(200);
      expect(updated.body.user.bio).toBe('Hello from Algiers');
      expect(updated.body.user.lastSeenPrivacy).toBe('EVERYBODY');
      expect(updated.body.user.settings.theme).toBe('dark');
      expect(updated.body.user.settings.showPreview).toBe(false);
      // Restore previews for later notification tests.
      await request(server).patch('/api/users/me').set(auth(amina)).send({ settings: { showPreview: true, theme: 'system' }, name: 'Amina' });
      // Invalid values are rejected.
      expect((await request(server).patch('/api/users/me').set(auth(amina)).send({ name: '   ' })).status).toBe(400);
      expect((await request(server).patch('/api/users/me').set(auth(amina)).send({ lastSeenPrivacy: 'SOMETIMES' })).status).toBe(400);
    });
  });

  describe('contacts, users and blocking', () => {
    it('syncs contacts and matches registered users', async () => {
      const res = await request(server).post('/api/users/contacts/sync').set(auth(amina)).send({
        contacts: [
          { phone: '+213 555 10 00 02', name: 'Yacine' },
          { phone: '+213555100003', name: 'Sara' },
          { phone: '+213555199999', name: 'Not Registered' },
        ],
      });
      expect(res.status).toBe(200);
      expect(res.body.matchedCount).toBe(2);
      const contacts = await request(server).get('/api/users/contacts').set(auth(amina));
      expect(contacts.body.contacts).toHaveLength(2);
      // Yacine also saves Amina so both are contacts (needed for presence visibility).
      await request(server).post('/api/users/contacts/sync').set(auth(yacine)).send({ contacts: [{ phone: amina.phone, name: 'Amina' }, { phone: sara.phone, name: 'Sara' }, { phone: karim.phone, name: 'Karim' }] });
      await request(server).post('/api/users/contacts/sync').set(auth(sara)).send({ contacts: [{ phone: amina.phone, name: 'Amina' }, { phone: yacine.phone, name: 'Yacine' }] });
    });

    it('searches users by name and phone', async () => {
      const byName = await request(server).get('/api/users/search?q=yac').set(auth(amina));
      expect(byName.status).toBe(200);
      expect(byName.body.users.map((user: { id: string }) => user.id)).toContain(yacine.userId);
      const byPhone = await request(server).get('/api/users/search?q=%2B213555100003').set(auth(amina));
      expect(byPhone.body.users.map((user: { id: string }) => user.id)).toContain(sara.userId);
      const empty = await request(server).get('/api/users/search?q=').set(auth(amina));
      expect(empty.body.users).toEqual([]);
    });

    it('blocks and unblocks a user, preventing messages while blocked', async () => {
      const chat = await request(server).post('/api/chats/private').set(auth(amina)).send({ userId: karim.userId });
      expect(chat.status).toBe(201);
      const chatId = (chat.body.chat as ChatDTO).id;

      expect((await request(server).post(`/api/users/${amina.userId}/block`).set(auth(karim))).status).toBe(200);
      const blockedSend = await request(server).post(`/api/chats/${chatId}/messages`).set(auth(amina)).send({ clientId: 'blocked-msg-001', type: 'TEXT', payload: { text: 'Hello?' } });
      expect(blockedSend.status).toBe(403);
      expect(blockedSend.body.error.code).toBe('BLOCKED');
      expect((await request(server).get('/api/users/blocked').set(auth(karim))).body.users).toHaveLength(1);

      expect((await request(server).delete(`/api/users/${amina.userId}/block`).set(auth(karim))).status).toBe(200);
      const allowed = await request(server).post(`/api/chats/${chatId}/messages`).set(auth(amina)).send({ clientId: 'unblocked-msg-1', type: 'TEXT', payload: { text: 'Hello again' } });
      expect(allowed.status).toBe(201);
      expect((await request(server).post(`/api/users/${sara.userId}/report`).set(auth(amina)).send({ reason: 'spam', details: 'test report' })).status).toBe(200);
    });
  });

  describe('private chat and messages', () => {
    it('creates a private chat once and returns the same chat on repeat', async () => {
      const first = await request(server).post('/api/chats/private').set(auth(amina)).send({ userId: yacine.userId });
      expect(first.status).toBe(201);
      privateChatId = (first.body.chat as ChatDTO).id;
      const second = await request(server).post('/api/chats/private').set(auth(yacine)).send({ userId: amina.userId });
      expect(second.body.chat.id).toBe(privateChatId);
      expect((await request(server).post('/api/chats/private').set(auth(amina)).send({ userId: amina.userId })).status).toBe(400);
    });

    it('blocks outsiders from reading or writing a chat', async () => {
      expect((await request(server).get(`/api/chats/${privateChatId}`).set(auth(sara))).status).toBe(403);
      expect((await request(server).get(`/api/chats/${privateChatId}/messages`).set(auth(sara))).status).toBe(403);
      const write = await request(server).post(`/api/chats/${privateChatId}/messages`).set(auth(sara)).send({ clientId: 'intruder-001', type: 'TEXT', payload: { text: 'hi' } });
      expect(write.status).toBe(403);
      expect((await request(server).get(`/api/chats/${privateChatId}`).set(auth(karim))).status).toBe(403);
    });

    it('sends messages idempotently and rejects empty or oversized text', async () => {
      const send = await request(server).post(`/api/chats/${privateChatId}/messages`).set(auth(amina)).send({ clientId: 'seed-message-001', type: 'TEXT', payload: { text: '  Salam Yacine  ' } });
      expect(send.status).toBe(201);
      const message = send.body.message as MessageDTO;
      firstTextMessageId = message.id;
      expect(message.payload.text).toBe('Salam Yacine');
      expect(message.senderId).toBe(amina.userId);
      expect(message.readBy).toEqual([]);
      expect(message.deliveredTo).toEqual([]);

      const duplicate = await request(server).post(`/api/chats/${privateChatId}/messages`).set(auth(amina)).send({ clientId: 'seed-message-001', type: 'TEXT', payload: { text: 'Salam Yacine' } });
      expect(duplicate.status).toBe(201);
      expect(duplicate.body.message.id).toBe(message.id);

      const empty = await request(server).post(`/api/chats/${privateChatId}/messages`).set(auth(amina)).send({ clientId: 'empty-message-01', type: 'TEXT', payload: { text: '   ' } });
      expect(empty.status).toBe(400);
      const long = await request(server).post(`/api/chats/${privateChatId}/messages`).set(auth(amina)).send({ clientId: 'long-message-001', type: 'TEXT', payload: { text: 'a'.repeat(4097) } });
      expect(long.status).toBe(400);
      const badType = await request(server).post(`/api/chats/${privateChatId}/messages`).set(auth(amina)).send({ clientId: 'bad-type-000001', type: 'IMAGE', payload: {} });
      expect(badType.status).toBe(400);
    });

    it('paginates history with a stable cursor and no duplicates', async () => {
      for (let index = 1; index <= 5; index += 1) {
        const res = await request(server).post(`/api/chats/${privateChatId}/messages`).set(auth(amina)).send({ clientId: `page-message-000${index}`, type: 'TEXT', payload: { text: `Page message ${index}` } });
        expect(res.status).toBe(201);
      }
      const collected: MessageDTO[] = [];
      let cursor: string | null = null;
      let pages = 0;
      for (;;) {
        const query = cursor ? `?limit=2&before=${cursor}` : '?limit=2';
        const page = await request(server).get(`/api/chats/${privateChatId}/messages${query}`).set(auth(yacine));
        expect(page.status).toBe(200);
        collected.push(...(page.body.items as MessageDTO[]));
        pages += 1;
        expect(page.body.hasMore).toBe(Boolean(page.body.nextCursor));
        if (!page.body.hasMore) break;
        cursor = page.body.nextCursor as string;
        if (pages > 10) throw new Error('Pagination did not terminate');
      }
      const ids = collected.map((item) => item.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(pages).toBeGreaterThanOrEqual(3);
      expect(ids).toContain(firstTextMessageId);
      expect(collected[0]?.payload.text).toBe('Page message 5');
      // Newest first ordering.
      for (let index = 1; index < collected.length; index += 1) {
        expect((collected[index - 1]?.createdAt ?? '') >= (collected[index]?.createdAt ?? '')).toBe(true);
      }
    });

    it('tracks delivered and read receipts', async () => {
      const pending = await request(server).get(`/api/chats/${privateChatId}/messages?limit=10`).set(auth(amina));
      const fromOthers = (pending.body.items as MessageDTO[]).filter((item) => item.senderId === amina.userId);
      expect(fromOthers.length).toBeGreaterThan(0);

      // Yacine fetches the history: the backend marks those messages delivered.
      await request(server).get(`/api/chats/${privateChatId}/messages?limit=10`).set(auth(yacine));
      await new Promise((resolve) => setTimeout(resolve, 100));
      const afterDelivered = await request(server).get(`/api/chats/${privateChatId}/messages?limit=10`).set(auth(amina));
      const delivered = (afterDelivered.body.items as MessageDTO[]).find((item) => item.id === firstTextMessageId);
      expect(delivered?.deliveredTo).toContain(yacine.userId);

      const unreadBefore = await request(server).get('/api/chats').set(auth(yacine));
      const chatBefore = (unreadBefore.body.chats as ChatDTO[]).find((chat) => chat.id === privateChatId);
      expect(chatBefore?.unreadCount).toBeGreaterThan(0);

      const read = await request(server).post(`/api/chats/${privateChatId}/read`).set(auth(yacine)).send({ messageIds: [firstTextMessageId] });
      expect(read.status).toBe(200);

      const afterRead = await request(server).get(`/api/chats/${privateChatId}/messages?limit=10`).set(auth(amina));
      const readMessage = (afterRead.body.items as MessageDTO[]).find((item) => item.id === firstTextMessageId);
      expect(readMessage?.readBy).toContain(yacine.userId);

      const unreadAfter = await request(server).get('/api/chats').set(auth(yacine));
      const chatAfter = (unreadAfter.body.chats as ChatDTO[]).find((chat) => chat.id === privateChatId);
      expect(chatAfter?.unreadCount).toBe(0);
    });

    it('edits within 15 minutes only', async () => {
      const edited = await request(server).patch(`/api/messages/${firstTextMessageId}`).set(auth(amina)).send({ text: 'Salam Yacine (edited)' });
      expect(edited.status).toBe(200);
      expect(edited.body.message.payload.text).toBe('Salam Yacine (edited)');
      expect(edited.body.message.editedAt).not.toBeNull();

      const notMine = await request(server).patch(`/api/messages/${firstTextMessageId}`).set(auth(yacine)).send({ text: 'Hacked' });
      expect(notMine.status).toBe(403);

      const { prisma } = await import('../../src/lib/prisma');
      await prisma.message.update({ where: { id: firstTextMessageId }, data: { createdAt: new Date(Date.now() - 20 * 60 * 1000) } });
      const late = await request(server).patch(`/api/messages/${firstTextMessageId}`).set(auth(amina)).send({ text: 'Too late' });
      expect(late.status).toBe(400);
      expect(late.body.error.code).toBe('EDIT_WINDOW_PASSED');
      await prisma.message.update({ where: { id: firstTextMessageId }, data: { createdAt: new Date() } });
    });

    it('reacts, stars and searches messages and chats', async () => {
      const reaction = await request(server).post(`/api/messages/${firstTextMessageId}/reactions`).set(auth(yacine)).send({ emoji: '👍' });
      expect(reaction.status).toBe(200);
      expect(reaction.body.reactions).toHaveLength(1);
      const changed = await request(server).post(`/api/messages/${firstTextMessageId}/reactions`).set(auth(yacine)).send({ emoji: '❤️' });
      expect(changed.body.reactions[0].emoji).toBe('❤️');
      expect((await request(server).post(`/api/messages/${firstTextMessageId}/reactions`).set(auth(yacine)).send({ emoji: 'abc' })).status).toBe(400);
      const removed = await request(server).delete(`/api/messages/${firstTextMessageId}/reactions`).set(auth(yacine));
      expect(removed.body.reactions).toEqual([]);

      expect((await request(server).post(`/api/messages/${firstTextMessageId}/star`).set(auth(amina))).status).toBe(200);
      const starred = await request(server).get('/api/messages/starred').set(auth(amina));
      expect((starred.body.messages as MessageDTO[]).map((item) => item.id)).toContain(firstTextMessageId);
      expect((await request(server).delete(`/api/messages/${firstTextMessageId}/star`).set(auth(amina))).body.ok).toBe(true);
      expect((await request(server).get('/api/messages/starred').set(auth(amina))).body.messages).toHaveLength(0);

      const chatSearch = await request(server).get(`/api/chats/${privateChatId}/search?q=Page%20message%203`).set(auth(yacine));
      expect(chatSearch.status).toBe(200);
      expect((chatSearch.body.messages as MessageDTO[])[0]?.payload.text).toBe('Page message 3');
      const otherSearch = await request(server).get(`/api/chats/${privateChatId}/search?q=Page%20message%203`).set(auth(sara));
      expect(otherSearch.status).toBe(403);

      const global = await request(server).get('/api/search?q=Yac').set(auth(amina));
      expect(global.status).toBe(200);
      expect(global.body.users.length).toBeGreaterThan(0);
      expect(global.body.chats.length).toBeGreaterThan(0);
    });

    it('deletes for me and for everyone', async () => {
      const sendForMe = await request(server).post(`/api/chats/${privateChatId}/messages`).set(auth(amina)).send({ clientId: 'delete-for-me-01', type: 'TEXT', payload: { text: 'Only for me' } });
      const idForMe = (sendForMe.body.message as MessageDTO).id;
      expect((await request(server).delete(`/api/messages/${idForMe}?scope=me`).set(auth(amina))).status).toBe(200);
      const aminaHistory = await request(server).get(`/api/chats/${privateChatId}/messages?limit=100`).set(auth(amina));
      expect((aminaHistory.body.items as MessageDTO[]).map((item) => item.id)).not.toContain(idForMe);
      const yacineHistory = await request(server).get(`/api/chats/${privateChatId}/messages?limit=100`).set(auth(yacine));
      expect((yacineHistory.body.items as MessageDTO[]).map((item) => item.id)).toContain(idForMe);

      expect((await request(server).delete(`/api/messages/${idForMe}?scope=everyone`).set(auth(yacine))).status).toBe(403);
      const sendForAll = await request(server).post(`/api/chats/${privateChatId}/messages`).set(auth(amina)).send({ clientId: 'delete-for-all-01', type: 'TEXT', payload: { text: 'Remove this' } });
      const idForAll = (sendForAll.body.message as MessageDTO).id;
      const deleted = await request(server).delete(`/api/messages/${idForAll}?scope=everyone`).set(auth(amina));
      expect(deleted.status).toBe(200);
      expect(deleted.body.deletedForEveryone).toBe(true);
      const tombstone = await request(server).get(`/api/chats/${privateChatId}/messages?limit=100`).set(auth(yacine));
      const tomb = (tombstone.body.items as MessageDTO[]).find((item) => item.id === idForAll);
      expect(tomb?.deletedAt).not.toBeNull();
      expect(tomb?.payload).toEqual({});
      // A deleted message cannot be reacted to or edited.
      expect((await request(server).post(`/api/messages/${idForAll}/reactions`).set(auth(yacine)).send({ emoji: '👍' })).status).toBe(409);
    });
  });

  describe('groups', () => {
    it('creates a group, adds and removes members, and manages admins', async () => {
      const created = await request(server).post('/api/chats/group').set(auth(amina)).send({ name: '  Desert Team  ', memberIds: [yacine.userId, sara.userId] });
      expect(created.status).toBe(201);
      const group = created.body.chat as ChatDTO;
      groupChatId = group.id;
      expect(group.name).toBe('Desert Team');
      expect(group.members).toHaveLength(3);
      expect(group.members.find((member) => member.userId === amina.userId)?.role).toBe('ADMIN');

      expect((await request(server).post('/api/chats/group').set(auth(amina)).send({ name: 'Empty', memberIds: [] })).status).toBe(400);
      expect((await request(server).post('/api/chats/group').set(auth(amina)).send({ name: '', memberIds: [yacine.userId] })).status).toBe(400);

      // Only admins can edit the group.
      expect((await request(server).patch(`/api/chats/${groupChatId}`).set(auth(yacine)).send({ name: 'Renamed' })).status).toBe(403);
      const renamed = await request(server).patch(`/api/chats/${groupChatId}`).set(auth(amina)).send({ name: 'Desert Team 2' });
      expect(renamed.status).toBe(200);
      expect(renamed.body.chat.name).toBe('Desert Team 2');

      const added = await request(server).post(`/api/chats/${groupChatId}/members`).set(auth(amina)).send({ userIds: [karim.userId] });
      expect(added.status).toBe(200);
      expect(added.body.chat.members).toHaveLength(4);
      expect((await request(server).post(`/api/chats/${groupChatId}/members`).set(auth(amina)).send({ userIds: [karim.userId] })).status).toBe(409);
      expect((await request(server).post(`/api/chats/${groupChatId}/members`).set(auth(yacine)).send({ userIds: [amina.userId] })).status).toBe(403);

      expect((await request(server).post(`/api/chats/${groupChatId}/admins`).set(auth(amina)).send({ userId: yacine.userId })).status).toBe(200);
      const promoted = await request(server).post(`/api/chats/${groupChatId}/admins`).set(auth(amina)).send({ userId: karim.userId });
      expect(promoted.body.chat.members.find((member: { userId: string }) => member.userId === karim.userId).role).toBe('ADMIN');
      expect((await request(server).delete(`/api/chats/${groupChatId}/admins/${karim.userId}`).set(auth(amina))).status).toBe(200);

      // Karim (member) leaves, then is removed by an admin.
      expect((await request(server).delete(`/api/chats/${groupChatId}/members/${karim.userId}`).set(auth(karim))).status).toBe(200);
      expect((await request(server).get(`/api/chats/${groupChatId}`).set(auth(karim))).status).toBe(403);
      const saraRemoved = await request(server).delete(`/api/chats/${groupChatId}/members/${sara.userId}`).set(auth(yacine));
      expect(saraRemoved.status).toBe(200);
      // Re-add Sara for later tests.
      expect((await request(server).post(`/api/chats/${groupChatId}/members`).set(auth(amina)).send({ userIds: [sara.userId] })).status).toBe(200);

      expect((await request(server).delete(`/api/chats/${groupChatId}/members/${yacine.userId}`).set(auth(yacine))).status).toBe(200);
      expect((await request(server).post(`/api/chats/${groupChatId}/admins`).set(auth(amina)).send({ userId: sara.userId })).status).toBe(200);
      // Amina leaves: the group keeps Sara as admin.
      expect((await request(server).delete(`/api/chats/${groupChatId}/members/${amina.userId}`).set(auth(amina))).status).toBe(200);
      const asSara = await request(server).get(`/api/chats/${groupChatId}`).set(auth(sara));
      expect(asSara.status).toBe(200);
      expect((asSara.body.chat as ChatDTO).members.map((member) => member.userId)).toEqual([sara.userId]);
      // Amina rejoins through an admin.
      expect((await request(server).post(`/api/chats/${groupChatId}/members`).set(auth(sara)).send({ userIds: [amina.userId, yacine.userId] })).status).toBe(200);
    });

    it('forwards messages into another chat', async () => {
      const forward = await request(server).post('/api/messages/forward').set(auth(amina)).send({ messageIds: [firstTextMessageId], chatIds: [groupChatId] });
      expect(forward.status).toBe(201);
      const forwarded = forward.body.messages as MessageDTO[];
      expect(forwarded).toHaveLength(1);
      expect(forwarded[0]?.forwardedFromId).toBe(firstTextMessageId);
      expect(forwarded[0]?.chatId).toBe(groupChatId);
      expect(forwarded[0]?.payload.text).toBe('Salam Yacine (edited)');
      expect((await request(server).post('/api/messages/forward').set(auth(karim)).send({ messageIds: [firstTextMessageId], chatIds: [groupChatId] })).status).toBe(403);
    });

    it('updates per-chat settings: pin, mute, archive, notification level', async () => {
      const pinned = await request(server).patch(`/api/chats/${privateChatId}/settings`).set(auth(amina)).send({ isPinned: true, isArchived: true, isMuted: true, notificationLevel: 'NONE' });
      expect(pinned.status).toBe(200);
      expect(pinned.body.chat.isPinned).toBe(true);
      expect(pinned.body.chat.isMuted).toBe(true);
      expect(pinned.body.chat.notificationLevel).toBe('NONE');
      const archivedList = await request(server).get('/api/chats?filter=archived').set(auth(amina));
      expect((archivedList.body.chats as ChatDTO[]).map((chat) => chat.id)).toContain(privateChatId);
      const activeList = await request(server).get('/api/chats').set(auth(amina));
      expect((activeList.body.chats as ChatDTO[]).map((chat) => chat.id)).not.toContain(privateChatId);
      // Pinned chats come first in the active list.
      const unpinned = await request(server).patch(`/api/chats/${privateChatId}/settings`).set(auth(amina)).send({ isPinned: false, isArchived: false, isMuted: false, notificationLevel: 'ALL' });
      expect(unpinned.body.chat.isPinned).toBe(false);
      expect((await request(server).patch(`/api/chats/${privateChatId}/settings`).set(auth(amina)).send({ notificationLevel: 'SOMETIMES' })).status).toBe(400);
      expect((await request(server).patch(`/api/chats/${privateChatId}/settings`).set(auth(amina)).send({})).status).toBe(400);
    });
  });

  describe('media, stickers and GIFs', () => {
    let imageMediaId = '';
    let stickerId = '';

    it('uploads an image, serves it through a signed URL and sends it', async () => {
      const upload = await request(server).post('/api/media').set(auth(amina)).attach('file', PNG, { filename: 'photo.png', contentType: 'image/png' }).field('purpose', 'CHAT');
      expect(upload.status).toBe(201);
      const media = (upload.body as MediaUploadResponse).media;
      expect(media.mime).toBe('image/png');
      expect(media.kind).toBe('IMAGE');
      expect(media.width).toBe(1);
      imageMediaId = media.id;
      chatImageMediaId = media.id;

      const redirect = await request(server).get(`/api/media/${imageMediaId}`).set(auth(amina)).redirects(0);
      expect(redirect.status).toBe(302);
      const location = new URL(redirect.headers.location as string);
      expect(location.searchParams.get('sig')).toBeTruthy();
      const file = await request(server).get(`${location.pathname}${location.search}`);
      expect(file.status).toBe(200);
      expect(file.headers['content-type']).toContain('image/png');
      expect(file.headers['x-content-type-options']).toBe('nosniff');
      expect(file.headers['content-security-policy']).toContain("default-src 'none'");

      // Tampered signatures are rejected.
      expect((await request(server).get(`${location.pathname}?exp=${location.searchParams.get('exp')}&sig=${'0'.repeat(64)}`)).status).toBe(404);
      // Anonymous users cannot resolve media ids.
      expect((await request(server).get(`/api/media/${imageMediaId}`)).status).toBe(401);
      expect((await request(server).get('/api/media/00000000-0000-4000-8000-000000000000').set(auth(amina))).status).toBe(404);

      const send = await request(server).post(`/api/chats/${privateChatId}/messages`).set(auth(amina)).send({
        clientId: 'image-message-001',
        type: 'IMAGE',
        payload: { media: { mediaId: imageMediaId, mime: 'image/png', size: 100, kind: 'IMAGE' }, text: 'A tiny photo' },
      });
      expect(send.status).toBe(201);
      const message = send.body.message as MessageDTO;
      expect(message.type).toBe('IMAGE');
      expect(message.payload.media?.mediaId).toBe(imageMediaId);
      expect(message.payload.media?.width).toBe(1);
      expect(message.payload.text).toBe('A tiny photo');

      const gallery = await request(server).get(`/api/chats/${privateChatId}/media?type=image`).set(auth(yacine));
      expect(gallery.status).toBe(200);
      expect((gallery.body.items as MessageDTO[]).some((item) => item.id === message.id)).toBe(true);

      // An attachment that does not match the message type is rejected.
      const wrongKind = await request(server).post(`/api/chats/${privateChatId}/messages`).set(auth(amina)).send({
        clientId: 'wrong-kind-00001',
        type: 'AUDIO',
        payload: { media: { mediaId: imageMediaId, mime: 'image/png', size: 100, kind: 'IMAGE' } },
      });
      expect(wrongKind.status).toBe(400);
    });

    it('rejects dangerous or oversized uploads', async () => {
      const exe = await request(server).post('/api/media').set(auth(amina)).attach('file', Buffer.from('MZ\u0090\u0000executable content', 'latin1'), { filename: 'virus.jpg', contentType: 'image/jpeg' }).field('purpose', 'CHAT');
      expect(exe.status).toBe(400);
      expect(exe.body.error.code).toBe('UNSUPPORTED_MEDIA');

      const html = await request(server).post('/api/media').set(auth(amina)).attach('file', Buffer.from('<html><script>alert(1)</script></html>'), { filename: 'x.png', contentType: 'image/png' }).field('purpose', 'CHAT');
      expect(html.status).toBe(400);

      // Declared jpeg but PNG bytes: the declared type does not match the content.
      const jpegAsSticker = await request(server).post('/api/media').set(auth(amina)).attach('file', PNG, { filename: 'sticker.jpg', contentType: 'image/jpeg' }).field('purpose', 'STICKER');
      expect(jpegAsSticker.status).toBe(400);
      expect(jpegAsSticker.body.error.code).toBe('UNSUPPORTED_MEDIA');
      const bigSticker = Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024 + 100)]);
      const tooBig = await request(server).post('/api/media').set(auth(amina)).attach('file', bigSticker, { filename: 'big.png', contentType: 'image/png' }).field('purpose', 'STICKER');
      expect(tooBig.status).toBe(413);
      expect(tooBig.body.error.code).toBe('UPLOAD_TOO_LARGE');

      const badPurpose = await request(server).post('/api/media').set(auth(amina)).attach('file', PNG, { filename: 'photo.png', contentType: 'image/png' }).field('purpose', 'HACK');
      expect(badPurpose.status).toBe(400);
      expect((await request(server).post('/api/media').attach('file', PNG, { filename: 'photo.png', contentType: 'image/png' }).field('purpose', 'CHAT')).status).toBe(401);
    });

    it('creates sticker packs, custom stickers, favorites and sends stickers', async () => {
      // The seed script normally creates the system pack; create it here for an isolated test database.
      const { prisma } = await import('../../src/lib/prisma');
      const existingSystemPack = await prisma.stickerPack.findFirst({ where: { isSystem: true }, select: { id: true } });
      if (!existingSystemPack) {
        await prisma.stickerPack.create({
          data: {
            name: 'Emoji Stickers',
            isSystem: true,
            stickers: { create: [{ name: 'Laugh', emoji: '😂', builtinEmoji: '😂', tags: ['laugh', 'funny'] }] },
          },
        });
      }
      const packsBefore = await request(server).get('/api/stickers/packs').set(auth(amina));
      expect(packsBefore.status).toBe(200);
      const systemPack = (packsBefore.body.packs as StickerPackDTO[]).find((pack) => pack.isSystem);
      expect(systemPack?.stickers.length).toBeGreaterThan(0);
      expect(systemPack?.stickers[0]?.builtinEmoji).toBeTruthy();

      const createdPack = await request(server).post('/api/stickers/packs').set(auth(amina)).send({ name: 'My Stickers' });
      expect(createdPack.status).toBe(201);
      const pack = createdPack.body.pack as StickerPackDTO;

      const stickerUpload = await request(server).post('/api/media').set(auth(amina)).attach('file', PNG, { filename: 'sticker.png', contentType: 'image/png' }).field('purpose', 'STICKER');
      expect(stickerUpload.status).toBe(201);
      const stickerMedia = (stickerUpload.body as MediaUploadResponse).media;

      expect((await request(server).post('/api/stickers/stickers').set(auth(yacine)).send({ packId: pack.id, mediaId: stickerMedia.id })).status).toBe(403);
      const chatMediaAsSticker = await request(server).post('/api/stickers/stickers').set(auth(amina)).send({ packId: pack.id, mediaId: imageMediaId });
      expect(chatMediaAsSticker.status).toBe(400);

      const createdSticker = await request(server).post('/api/stickers/stickers').set(auth(amina)).send({ packId: pack.id, mediaId: stickerMedia.id, emoji: '😀', name: 'Smile', tags: ['Happy'] });
      expect(createdSticker.status).toBe(201);
      const sticker = createdSticker.body.sticker as StickerDTO;
      stickerId = sticker.id;
      expect(sticker.media?.mediaId).toBe(stickerMedia.id);

      const favorite = await request(server).post(`/api/stickers/stickers/${stickerId}/favorite`).set(auth(amina));
      expect(favorite.status).toBe(200);
      expect(favorite.body.sticker.isFavorite).toBe(true);
      const packsAfter = await request(server).get('/api/stickers/packs').set(auth(amina));
      const ownPack = (packsAfter.body.packs as StickerPackDTO[]).find((item) => item.id === pack.id);
      expect(ownPack?.isOwn).toBe(true);
      expect(ownPack?.stickers[0]?.isFavorite).toBe(true);

      // Send an emoji sticker and a custom sticker.
      const emojiSticker = systemPack?.stickers[0];
      const sendEmoji = await request(server).post(`/api/chats/${privateChatId}/messages`).set(auth(amina)).send({ clientId: 'sticker-msg-0001', type: 'STICKER', payload: { sticker: { stickerId: emojiSticker?.id } } });
      expect(sendEmoji.status).toBe(201);
      expect((sendEmoji.body.message as MessageDTO).payload.sticker?.builtinEmoji).toBe(emojiSticker?.builtinEmoji);

      const sendCustom = await request(server).post(`/api/chats/${privateChatId}/messages`).set(auth(amina)).send({ clientId: 'sticker-msg-0002', type: 'STICKER', payload: { sticker: { stickerId } } });
      expect(sendCustom.status).toBe(201);
      const customMessage = sendCustom.body.message as MessageDTO;
      expect(customMessage.payload.sticker?.media?.mediaId).toBe(stickerMedia.id);
      expect((await request(server).delete(`/api/stickers/stickers/${stickerId}`).set(auth(amina))).status).toBe(200);
    });

    it('reports GIF search as unavailable when no provider is configured', async () => {
      const res = await request(server).get('/api/gifs/search?q=cat').set(auth(amina));
      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe('PROVIDER_UNAVAILABLE');
      const body = res.body as { error: { code: string } } & Partial<GifSearchResponse>;
      expect(body.error.code).toBe('PROVIDER_UNAVAILABLE');
    });
  });

  describe('stories', () => {
    let aminaStoryId = '';
    let selectedStoryId = '';

    it('posts stories with privacy rules and shows a grouped feed', async () => {
      const invalid = await request(server).post('/api/stories').set(auth(amina)).send({ type: 'TEXT', text: '   ', privacy: 'ALL_CONTACTS' });
      expect(invalid.status).toBe(400);
      expect((await request(server).post('/api/stories').set(auth(amina)).send({ type: 'TEXT', text: 'Hi', privacy: 'ALL_CONTACTS', backgroundColor: 'red' })).status).toBe(400);
      expect((await request(server).post('/api/stories').set(auth(amina)).send({ type: 'IMAGE', privacy: 'ALL_CONTACTS' })).status).toBe(400);
      expect((await request(server).post('/api/stories').set(auth(amina)).send({ type: 'TEXT', text: 'Hi', privacy: 'SELECTED', selectedUserIds: [] })).status).toBe(400);

      const textStory = await request(server).post('/api/stories').set(auth(amina)).send({ type: 'TEXT', text: 'Good morning Algiers', backgroundColor: '#0F766E', fontFamily: 'bold', privacy: 'ALL_CONTACTS' });
      expect(textStory.status).toBe(201);
      const story = textStory.body.story as StoryDTO;
      aminaStoryId = story.id;
      expect(story.text).toBe('Good morning Algiers');
      expect(story.backgroundColor).toBe('#0F766E');
      const lifetime = new Date(story.expiresAt).getTime() - new Date(story.createdAt).getTime();
      expect(lifetime).toBeGreaterThan(24 * 60 * 60 * 1000 - 5000);
      expect(lifetime).toBeLessThanOrEqual(24 * 60 * 60 * 1000 + 1000);

      // Image story (uploaded with purpose STORY).
      const storyUpload = await request(server).post('/api/media').set(auth(amina)).attach('file', PNG, { filename: 'story.png', contentType: 'image/png' }).field('purpose', 'STORY');
      expect(storyUpload.status).toBe(201);
      const imageStory = await request(server).post('/api/stories').set(auth(amina)).send({ type: 'IMAGE', mediaId: (storyUpload.body as MediaUploadResponse).media.id, caption: 'Sunrise', privacy: 'ALL_CONTACTS' });
      expect(imageStory.status).toBe(201);
      expect((imageStory.body.story as StoryDTO).media?.mediaId).toBe((storyUpload.body as MediaUploadResponse).media.id);

      // Selected-only story for Sara.
      const selected = await request(server).post('/api/stories').set(auth(amina)).send({ type: 'TEXT', text: 'Only for Sara', privacy: 'SELECTED', selectedUserIds: [sara.userId] });
      expect(selected.status).toBe(201);
      selectedStoryId = (selected.body.story as StoryDTO).id;

      const yacineFeed = await request(server).get('/api/stories').set(auth(yacine));
      expect(yacineFeed.status).toBe(200);
      const yacineGroup = (yacineFeed.body.groups as StoryGroupDTO[]).find((group) => group.user.id === amina.userId);
      expect(yacineGroup?.stories.map((item) => item.id)).toContain(aminaStoryId);
      expect(yacineGroup?.stories.map((item) => item.id)).not.toContain(selectedStoryId);

      const saraFeed = await request(server).get('/api/stories').set(auth(sara));
      const saraGroup = (saraFeed.body.groups as StoryGroupDTO[]).find((group) => group.user.id === amina.userId);
      expect(saraGroup?.stories.map((item) => item.id)).toContain(selectedStoryId);
      // Karim is not in Amina's contacts.
      const karimFeed = await request(server).get('/api/stories').set(auth(karim));
      expect((karimFeed.body.groups as StoryGroupDTO[]).some((group) => group.user.id === amina.userId)).toBe(false);
    });

    it('records views, lists viewers, replies and deletes', async () => {
      expect((await request(server).post(`/api/stories/${selectedStoryId}/view`).set(auth(yacine))).status).toBe(403);
      expect((await request(server).post(`/api/stories/${selectedStoryId}/view`).set(auth(sara))).status).toBe(200);
      expect((await request(server).post(`/api/stories/${aminaStoryId}/view`).set(auth(yacine))).status).toBe(200);
      // Viewing twice does not duplicate the viewer.
      expect((await request(server).post(`/api/stories/${aminaStoryId}/view`).set(auth(yacine))).status).toBe(200);

      const viewers = await request(server).get(`/api/stories/${aminaStoryId}/viewers`).set(auth(amina));
      expect(viewers.status).toBe(200);
      expect(viewers.body.viewers).toHaveLength(1);
      expect(viewers.body.viewers[0].user.id).toBe(yacine.userId);
      expect((await request(server).get(`/api/stories/${aminaStoryId}/viewers`).set(auth(yacine))).status).toBe(403);

      const feed = await request(server).get('/api/stories').set(auth(yacine));
      const mine = (feed.body.groups as StoryGroupDTO[]).find((group) => group.user.id === amina.userId);
      expect(mine?.stories.find((item) => item.id === aminaStoryId)?.viewedByMe).toBe(true);

      const reply = await request(server).post(`/api/stories/${aminaStoryId}/reply`).set(auth(yacine)).send({ text: 'Nice morning!' });
      expect(reply.status).toBe(200);
      expect((await request(server).post(`/api/stories/${aminaStoryId}/reply`).set(auth(amina)).send({ text: 'My own story' })).status).toBe(400);
      const history = await request(server).get(`/api/chats/${privateChatId}/messages?limit=10`).set(auth(amina));
      expect((history.body.items as MessageDTO[]).some((item) => item.payload.text === 'Nice morning!' && item.senderId === yacine.userId)).toBe(true);

      expect((await request(server).delete(`/api/stories/${selectedStoryId}`).set(auth(yacine))).status).toBe(403);
      expect((await request(server).delete(`/api/stories/${selectedStoryId}`).set(auth(amina))).status).toBe(200);

      const { prisma } = await import('../../src/lib/prisma');
      await prisma.story.update({ where: { id: aminaStoryId }, data: { expiresAt: new Date(Date.now() - 1000) } });
      const afterExpiry = await request(server).get('/api/stories').set(auth(yacine));
      const expiredGroup = (afterExpiry.body.groups as StoryGroupDTO[]).find((group) => group.user.id === amina.userId);
      expect(expiredGroup?.stories.map((item) => item.id) ?? []).not.toContain(aminaStoryId);

      const { purgeExpiredStories } = await import('../../src/services/stories');
      const purged = await purgeExpiredStories();
      expect(purged).toBeGreaterThanOrEqual(1);
      expect(await prisma.story.findUnique({ where: { id: aminaStoryId } })).toBeNull();
    });
  });

  describe('notes', () => {
    let noteId = '';

    it('creates, lists, searches and updates notes with attachments', async () => {
      const imageUpload = await request(server).post('/api/media').set(auth(amina)).attach('file', PNG, { filename: 'note.png', contentType: 'image/png' }).field('purpose', 'NOTE');
      expect(imageUpload.status).toBe(201);
      const noteMedia = (imageUpload.body as MediaUploadResponse).media;

      const created = await request(server).post('/api/notes').set(auth(amina)).send({
        title: 'Weekend ideas',
        isPinned: true,
        items: [
          { type: 'TEXT', text: 'Buy coffee beans' },
          { type: 'IMAGE', media: { mediaId: noteMedia.id, mime: 'image/png', size: 100, kind: 'IMAGE' } },
        ],
      });
      expect(created.status).toBe(201);
      const note = created.body.note;
      noteId = note.id;
      expect(note.title).toBe('Weekend ideas');
      expect(note.items).toHaveLength(2);
      expect(note.items[1].media.mediaId).toBe(noteMedia.id);
      expect(note.isPinned).toBe(true);

      const withChatMedia = await request(server).post('/api/notes').set(auth(amina)).send({ title: 'Bad', items: [{ type: 'IMAGE', media: { mediaId: chatImageMediaId, mime: 'image/png', size: 100, kind: 'IMAGE' } }] });
      expect(withChatMedia.status).toBe(400);

      const list = await request(server).get('/api/notes').set(auth(amina));
      expect(list.body.notes).toHaveLength(1);
      expect((await request(server).get('/api/notes?q=coffee').set(auth(amina))).body.notes).toHaveLength(1);
      expect((await request(server).get('/api/notes?q=nothing').set(auth(amina))).body.notes).toHaveLength(0);
      expect((await request(server).get(`/api/notes/${noteId}`).set(auth(yacine))).status).toBe(404);
    });

    it('updates, shares to a chat and deletes a note', async () => {
      const updated = await request(server).patch(`/api/notes/${noteId}`).set(auth(amina)).send({ title: 'Weekend ideas v2', items: [{ type: 'TEXT', text: 'Buy coffee beans and tea' }], isPinned: false });
      expect(updated.status).toBe(200);
      expect(updated.body.note.title).toBe('Weekend ideas v2');
      expect(updated.body.note.isPinned).toBe(false);
      expect(updated.body.note.items).toHaveLength(1);
      expect(updated.body.note.items[0].text).toBe('Buy coffee beans and tea');

      // Foreign notes are reported as not found (no existence leak).
      expect((await request(server).post(`/api/notes/${noteId}/share`).set(auth(karim)).send({ chatId: privateChatId })).status).toBe(404);
      const shared = await request(server).post(`/api/notes/${noteId}/share`).set(auth(amina)).send({ chatId: privateChatId });
      expect(shared.status).toBe(200);
      const history = await request(server).get(`/api/chats/${privateChatId}/messages?limit=10`).set(auth(yacine));
      const texts = (history.body.items as MessageDTO[]).map((item) => item.payload.text);
      expect(texts).toContain('Weekend ideas v2');
      expect(texts).toContain('Buy coffee beans and tea');

      expect((await request(server).delete(`/api/notes/${noteId}`).set(auth(amina))).status).toBe(200);
      expect((await request(server).get('/api/notes').set(auth(amina))).body.notes).toHaveLength(0);
      expect((await request(server).get(`/api/notes/${noteId}`).set(auth(amina))).status).toBe(404);
    });
  });

  describe('realtime (Socket.IO)', () => {
    it('rejects sockets without a valid token', async () => {
      const socket = createClient(baseUrl, { auth: { token: 'bad-token' }, transports: ['websocket'], reconnection: false, forceNew: true });
      const message = await new Promise<string>((resolve) => {
        socket.on('connect_error', (error) => resolve(error.message));
      });
      socket.disconnect();
      expect(message).toBe('UNAUTHORIZED');
    });

    it('connects both users, broadcasts presence and delivers messages in real time', async () => {
      const aminaSocket = await connectSocket(amina);
      expect(aminaSocket.connected).toBe(true);
      const presencePromise = onceWhere(aminaSocket, 'presence:update', (event) => event.userId === yacine.userId);
      const yacineSocket = await connectSocket(yacine);
      const presence = await presencePromise;
      expect(presence.userId).toBe(yacine.userId);
      expect(presence.online).toBe(true);
      expect(presence.visible).toBe(true);

      const lastSeenBefore = (await request(server).get(`/api/users/${amina.userId}`).set(auth(yacine))).body.user.online;
      expect(lastSeenBefore).toBe(true);

      const newMessagePromise = once(yacineSocket, 'message:new');
      const ack = await new Promise<Ack<MessageDTO>>((resolve) => {
        aminaSocket.emit('message:send', { chatId: privateChatId, clientId: 'socket-message-001', type: 'TEXT', payload: { text: 'Hello over sockets' } }, resolve);
      });
      expect(ack.ok).toBe(true);
      if (!ack.ok) throw new Error('send failed');
      const message = ack.data;
      expect(message.payload.text).toBe('Hello over sockets');
      const received = await newMessagePromise;
      expect(received.id).toBe(message.id);
      expect(received.deliveredTo).toContain(yacine.userId);

      // Idempotent resend over the socket returns the same message.
      const duplicate = await new Promise<Ack<MessageDTO>>((resolve) => {
        aminaSocket.emit('message:send', { chatId: privateChatId, clientId: 'socket-message-001', type: 'TEXT', payload: { text: 'Hello over sockets' } }, resolve);
      });
      expect(duplicate.ok && duplicate.data.id).toBe(message.id);

      // Invalid payload returns a structured error.
      const badAck = await new Promise<Ack<MessageDTO>>((resolve) => {
        aminaSocket.emit('message:send', { chatId: privateChatId, clientId: 'socket-bad-000001', type: 'TEXT', payload: { text: '' } }, resolve);
      });
      expect(badAck.ok).toBe(false);
      if (!badAck.ok) expect(badAck.error.code).toBe('VALIDATION_ERROR');

      // Outsider is rejected.
      const karimSocket = await connectSocket(karim);
      const outsider = await new Promise<Ack<MessageDTO>>((resolve) => {
        karimSocket.emit('message:send', { chatId: privateChatId, clientId: 'outsider-socket-1', type: 'TEXT', payload: { text: 'Hi' } }, resolve);
      });
      expect(outsider.ok).toBe(false);
      if (!outsider.ok) expect(outsider.error.code).toBe('FORBIDDEN');

      // Typing indicator.
      const typingPromise = once(aminaSocket, 'typing');
      yacineSocket.emit('typing:set', { chatId: privateChatId, isTyping: true });
      const typing = await typingPromise;
      expect(typing).toEqual({ chatId: privateChatId, userId: yacine.userId, isTyping: true });

      // Read receipt.
      const receiptPromise = onceWhere(aminaSocket, 'receipt:update', (event) => event.status === 'read' && event.userId === yacine.userId);
      const readAck = await new Promise<Ack<null>>((resolve) => {
        yacineSocket.emit('message:read', { chatId: privateChatId, messageIds: [message.id] }, resolve);
      });
      expect(readAck.ok).toBe(true);
      const receipt = await receiptPromise;
      expect(receipt.status).toBe('read');
      expect(receipt.userId).toBe(yacine.userId);
      expect(receipt.messageIds).toContain(message.id);

      // Reactions and edits reach the other member.
      const updatePromise = once(aminaSocket, 'message:updated');
      const reactAck = await new Promise<Ack<MessageDTO['reactions']>>((resolve) => {
        yacineSocket.emit('message:react', { messageId: message.id, emoji: '🔥' }, resolve);
      });
      expect(reactAck.ok).toBe(true);
      const updated = await updatePromise;
      expect(updated.message.reactions[0]?.emoji).toBe('🔥');

      const deletePromise = once(yacineSocket, 'message:deleted');
      const deleteRes = await request(server).delete(`/api/messages/${message.id}?scope=everyone`).set(auth(amina));
      expect(deleteRes.status).toBe(200);
      const deletedEvent = await deletePromise;
      expect(deletedEvent.messageId).toBe(message.id);
      expect(deletedEvent.deletedForEveryone).toBe(true);
    });

    it('relays call invite, accept, signal, decline and end events', async () => {
      const aminaSocket = amina.socket;
      const yacineSocket = yacine.socket;
      if (!aminaSocket || !yacineSocket) throw new Error('Sockets must be connected');

      const created = await request(server).post('/api/calls').set(auth(amina)).send({ calleeId: yacine.userId, type: 'VOICE' });
      expect(created.status).toBe(201);
      const call = created.body.call as CallDTO;
      expect(call.status).toBe('RINGING');
      expect(call.chatId).toBe(privateChatId);

      const incomingPromise = once(yacineSocket, 'call:incoming');
      const inviteAck = await new Promise<Ack<CallDTO>>((resolve) => {
        aminaSocket.emit('call:invite', { callId: call.id, calleeId: yacine.userId, type: 'VOICE' }, resolve);
      });
      expect(inviteAck.ok).toBe(true);
      const incoming = await incomingPromise;
      expect(incoming.id).toBe(call.id);
      expect(incoming.callerId).toBe(amina.userId);

      // Only the callee may accept.
      const wrongAccept = await request(server).post(`/api/calls/${call.id}/accept`).set(auth(amina));
      expect(wrongAccept.status).toBe(403);

      const acceptedPromise = once(aminaSocket, 'call:accepted');
      const acceptAck = await new Promise<Ack<null>>((resolve) => {
        yacineSocket.emit('call:accept', { callId: call.id }, resolve);
      });
      expect(acceptAck.ok).toBe(true);
      expect((await acceptedPromise).byUserId).toBe(yacine.userId);

      const signalPromise = once(yacineSocket, 'call:signal');
      const signalAck = await new Promise<Ack<null>>((resolve) => {
        aminaSocket.emit('call:signal', { callId: call.id, toUserId: yacine.userId, signal: { type: 'offer', sdp: 'v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\n' } }, resolve);
      });
      expect(signalAck.ok).toBe(true);
      const signal = await signalPromise;
      expect(signal.fromUserId).toBe(amina.userId);
      expect(signal.signal.type).toBe('offer');

      const endedPromise = once(aminaSocket, 'call:ended');
      const endAck = await new Promise<Ack<null>>((resolve) => {
        yacineSocket.emit('call:end', { callId: call.id }, resolve);
      });
      expect(endAck.ok).toBe(true);
      const ended = await endedPromise;
      expect(ended.callId).toBe(call.id);
      expect(ended.reason).toBe('ended');

      const history = await request(server).get('/api/calls').set(auth(amina));
      expect(history.status).toBe(200);
      const finished = (history.body.calls as CallDTO[]).find((item) => item.id === call.id);
      expect(finished?.status).toBe('ENDED');
      expect(finished?.endedAt).not.toBeNull();
      expect(finished?.durationSeconds).toBeGreaterThanOrEqual(0);

      // Second call: declined.
      const second = (await request(server).post('/api/calls').set(auth(amina)).send({ calleeId: yacine.userId, type: 'VIDEO' })).body.call as CallDTO;
      const incoming2 = once(yacineSocket, 'call:incoming');
      aminaSocket.emit('call:invite', { callId: second.id, calleeId: yacine.userId, type: 'VIDEO' });
      await incoming2;
      const declinedPromise = once(aminaSocket, 'call:declined');
      yacineSocket.emit('call:decline', { callId: second.id });
      expect((await declinedPromise).callId).toBe(second.id);

      // Third call: caller cancels before an answer.
      const third = (await request(server).post('/api/calls').set(auth(amina)).send({ calleeId: yacine.userId, type: 'VOICE' })).body.call as CallDTO;
      const incoming3 = once(yacineSocket, 'call:incoming');
      aminaSocket.emit('call:invite', { callId: third.id, calleeId: yacine.userId, type: 'VOICE' });
      await incoming3;
      const cancelledPromise = once(yacineSocket, 'call:ended');
      aminaSocket.emit('call:end', { callId: third.id });
      expect((await cancelledPromise).reason).toBe('cancelled');

      // Stale ringing calls become MISSED.
      const { prisma } = await import('../../src/lib/prisma');
      const fourth = (await request(server).post('/api/calls').set(auth(amina)).send({ calleeId: karim.userId, type: 'VOICE' })).body.call as CallDTO;
      await prisma.call.update({ where: { id: fourth.id }, data: { createdAt: new Date(Date.now() - 120_000) } });
      const { expireStaleCalls } = await import('../../src/services/calls');
      expect(await expireStaleCalls()).toBeGreaterThanOrEqual(1);
      expect((await prisma.call.findUnique({ where: { id: fourth.id } }))?.status).toBe('MISSED');
    });

    it('disconnects cleanly and reports presence updates', async () => {
      const aminaSocket = amina.socket;
      const yacineSocket = yacine.socket;
      if (!aminaSocket || !yacineSocket) throw new Error('Sockets must be connected');
      const offlinePromise = onceWhere(aminaSocket, 'presence:update', (event) => event.userId === yacine.userId && !event.online);
      yacineSocket.disconnect();
      const offline = await offlinePromise;
      expect(offline.userId).toBe(yacine.userId);
      expect(offline.online).toBe(false);
      expect(offline.visible).toBe(true);
      expect(offline.lastSeenAt).not.toBeNull();

      const onlinePromise = onceWhere(aminaSocket, 'presence:update', (event) => event.userId === yacine.userId && event.online);
      await connectSocket(yacine);
      const online = await onlinePromise;
      expect(online.userId).toBe(yacine.userId);
      expect(online.online).toBe(true);
    });
  });

  describe('notifications and account lifecycle', () => {
    it('registers and removes a device token', async () => {
      const ok = await request(server).post('/api/notifications/token').set(auth(amina)).send({ token: 'fcm-token-example-1234567890', platform: 'android' });
      expect(ok.status).toBe(200);
      // Registering the same token again for another user moves it.
      expect((await request(server).post('/api/notifications/token').set(auth(yacine)).send({ token: 'fcm-token-example-1234567890', platform: 'android' })).status).toBe(200);
      expect((await request(server).delete('/api/notifications/token').set(auth(yacine)).send({ token: 'fcm-token-example-1234567890' })).status).toBe(200);
      expect((await request(server).post('/api/notifications/token').set(auth(amina)).send({ token: 'short', platform: 'android' })).status).toBe(400);
    });

    it('logs out a single session', async () => {
      const rotated = await request(server).post('/api/auth/refresh').send({ refreshToken: karim.refresh });
      expect(rotated.status).toBe(200);
      const otherSession = rotated.body as AuthResponse;
      expect((await request(server).post('/api/auth/logout').set('Authorization', `Bearer ${otherSession.accessToken}`).send({ refreshToken: otherSession.refreshToken })).status).toBe(200);
      expect((await request(server).post('/api/auth/refresh').send({ refreshToken: otherSession.refreshToken })).status).toBe(401);
    });

    it('deletes an account: anonymizes it, revokes access and frees the phone number', async () => {
      const saraSocket = sara.socket ?? (await connectSocket(sara));
      expect(saraSocket.connected).toBe(true);
      // Sara leaves a message so we can check that old messages keep a deleted sender.
      const legacySend = await request(server).post(`/api/chats/${groupChatId}/messages`).set(auth(sara)).send({ clientId: 'sara-legacy-msg-1', type: 'TEXT', payload: { text: 'See you later' } });
      expect(legacySend.status).toBe(201);

      const deleted = await request(server).delete('/api/auth/account').set(auth(sara));
      expect(deleted.status).toBe(200);

      // The access token stops working immediately.
      expect((await request(server).get('/api/users/me').set(auth(sara))).status).toBe(401);
      // The profile is gone for other users.
      expect((await request(server).get(`/api/users/${sara.userId}`).set(auth(amina))).status).toBe(404);
      // Sara is no longer a member of the group chat.
      const group = await request(server).get(`/api/chats/${groupChatId}`).set(auth(amina));
      expect(group.status).toBe(200);
      expect((group.body.chat as ChatDTO).members.map((member) => member.userId)).not.toContain(sara.userId);

      // Old messages from Sara still exist, but the sender is shown as deleted.
      const history = await request(server).get(`/api/chats/${groupChatId}/messages?limit=50`).set(auth(amina));
      const legacy = (history.body.items as MessageDTO[]).find((item) => item.senderId === sara.userId);
      expect(legacy).toBeDefined();
      expect(legacy?.sender?.name).toBe('');

      // Story feed no longer shows her stories; notes are soft deleted.
      const feed = await request(server).get('/api/stories').set(auth(amina));
      expect((feed.body.groups as StoryGroupDTO[]).some((item) => item.user.id === sara.userId)).toBe(false);

      // The phone number can register again and becomes a new account.
      // Move the last OTP request back in time to skip the 60 second resend cooldown.
      const { prisma } = await import('../../src/lib/prisma');
      await prisma.otpCode.updateMany({ where: { phone: sara.phone }, data: { createdAt: new Date(Date.now() - 120_000) } });
      const freshOtp = await request(server).post('/api/auth/otp/request').send({ phone: sara.phone });
      expect(freshOtp.status).toBe(200);
      const fresh = (await request(server).post('/api/auth/otp/verify').send({ phone: sara.phone, code: freshOtp.body.devCode })).body as AuthResponse;
      expect(fresh.isNewUser).toBe(true);
      expect(fresh.user.id).not.toBe(sara.userId);
      expect(fresh.user.name).toBe('');
    });

    it('rejects requests with expired or malformed tokens on protected routes', async () => {
      expect((await request(server).get('/api/chats')).status).toBe(401);
      expect((await request(server).post('/api/auth/refresh').send({ refreshToken: 'tiny' })).status).toBe(400);
      expect((await request(server).post('/api/auth/refresh').send({})).status).toBe(400);
    });
  });
});
