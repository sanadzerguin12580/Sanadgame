import type { Server as HttpServer } from 'http';
import { Server } from 'socket.io';
import { CALL_TYPES, rooms, type AckFn, type CallSignal, type ClientToServerEvents, type ServerToClientEvents } from '@chat/shared';
import { z } from 'zod';
import { corsOrigins } from '../config/env';
import { AppError, isAppError } from '../lib/errors';
import { bearerFromHeader, verifyAccessToken } from '../lib/jwt';
import { logger } from '../lib/logger';
import { addSocket, isOnline, removeSocket, setTyping } from '../lib/presence';
import { prisma } from '../lib/prisma';
import { requireActiveMembership } from '../services/access';
import { isUserDisabled } from '../services/auth';
import { acceptCall, declineCall, endCall, inviteCall, serializeCall } from '../services/calls';
import { deliverMessages, deliverPending, editMessage, reactToMessage, readMessages, sendMessageAndBroadcast } from '../services/messages';
import { lastSeenVisibility } from '../services/users';
import { messageTypeSchema, parseInput, reactionEmojiSchema } from '../services/validation';
import { emitToChat, emitToUsers, setIo, type AppServer, type AppSocket, type SocketData } from './bus';

/* ------------------------------------------------------------------ */
/* Schema                                                              */
/* ------------------------------------------------------------------ */

const idSchema = z.string().uuid();

const sendSchema = z.object({
  chatId: idSchema,
  clientId: z.string().min(8).max(80),
  type: messageTypeSchema,
  payload: z.unknown(),
  replyToId: idSchema.nullable().optional(),
});

const editSchema = z.object({ messageId: idSchema, text: z.string().max(20_000) }).strict();
const reactSchema = z.object({ messageId: idSchema, emoji: z.string() }).strict();
const readSchema = z.object({ chatId: idSchema, messageIds: z.array(idSchema).min(1).max(200) }).strict();
const typingSchema = z.object({ chatId: idSchema, isTyping: z.boolean() }).strict();
const callInviteSchema = z.object({ callId: idSchema, calleeId: idSchema, type: z.enum(CALL_TYPES), chatId: idSchema.optional() }).strict();
const callIdSchema = z.object({ callId: idSchema }).strict();
const signalSchema = z
  .object({
    callId: idSchema,
    toUserId: idSchema,
    signal: z.discriminatedUnion('type', [
      z.object({ type: z.literal('offer'), sdp: z.string().min(10).max(100_000) }).strict(),
      z.object({ type: z.literal('answer'), sdp: z.string().min(10).max(100_000) }).strict(),
      z
        .object({
          type: z.literal('candidate'),
          candidate: z.string().min(1).max(4000),
          sdpMid: z.string().max(64).nullable(),
          sdpMLineIndex: z.number().int().min(0).max(64).nullable(),
        })
        .strict(),
    ]),
  })
  .strict();

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function toSocketError(error: unknown): { code: string; message: string } {
  if (isAppError(error)) return { code: error.code, message: error.message };
  if (error instanceof z.ZodError) return { code: 'VALIDATION_ERROR', message: 'Invalid input' };
  logger.error({ err: error instanceof Error ? error.message : String(error) }, 'Unhandled socket error');
  return { code: 'INTERNAL_ERROR', message: 'Something went wrong. Please try again.' };
}

async function respond<T>(ack: AckFn<T> | undefined, run: () => Promise<T>): Promise<void> {
  try {
    const data = await run();
    if (typeof ack === 'function') ack({ ok: true, data });
  } catch (error) {
    const socketError = toSocketError(error);
    if (typeof ack === 'function') ack({ ok: false, error: socketError });
  }
}

/** Tell chat partners (and the user's other devices) about a presence change. */
async function broadcastPresence(userId: string, online: boolean, lastSeenAt: Date | null): Promise<void> {
  try {
    const me = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, lastSeenPrivacy: true, deletedAt: true } });
    if (!me) return;
    const memberships = await prisma.chatMember.findMany({ where: { userId, leftAt: null }, select: { chatId: true } });
    const chatIds = memberships.map((membership) => membership.chatId);
    if (chatIds.length === 0) return;
    const partners = await prisma.chatMember.findMany({
      where: { chatId: { in: chatIds }, leftAt: null, userId: { not: userId } },
      select: { userId: true },
    });
    const partnerIds = Array.from(new Set(partners.map((partner) => partner.userId)));
    if (partnerIds.length === 0) return;

    // Viewers that saved the user in their contacts can see "contacts" last seen.
    const contactRows = await prisma.contact.findMany({ where: { contactUserId: userId, ownerId: { in: partnerIds } }, select: { ownerId: true } });
    const viewersWithContact = new Set(contactRows.map((row) => row.ownerId));
    const iso = lastSeenAt ? lastSeenAt.toISOString() : null;

    for (const partnerId of partnerIds) {
      const visible = me.lastSeenPrivacy === 'EVERYBODY' || (me.lastSeenPrivacy === 'CONTACTS' && viewersWithContact.has(partnerId));
      emitToUsers([partnerId], 'presence:update', { userId, online: visible ? online : false, lastSeenAt: visible ? iso : null, visible });
    }
    // Own devices always see the truth.
    emitToUsers([userId], 'presence:update', { userId, online, lastSeenAt: iso, visible: true });
  } catch (error) {
    logger.warn({ err: error instanceof Error ? error.message : String(error) }, 'Presence broadcast failed');
  }
}

/* ------------------------------------------------------------------ */
/* Connection handlers                                                 */
/* ------------------------------------------------------------------ */

/**
 * Join rooms, update presence and flush pending receipts.
 * Runs after the event listeners are registered so early events are never lost.
 */
async function setupConnection(socket: AppSocket, userId: string): Promise<void> {
  await socket.join(rooms.user(userId));
  const memberships = await prisma.chatMember.findMany({ where: { userId, leftAt: null }, select: { chatId: true } });
  await Promise.all(memberships.map((membership) => socket.join(rooms.chat(membership.chatId))));

  const { becameOnline } = await addSocket(userId, socket.id);
  if (becameOnline) {
    const now = new Date();
    await prisma.user.update({ where: { id: userId }, data: { lastSeenAt: now } }).catch(() => undefined);
    await broadcastPresence(userId, true, now);
  }

  // Messages that reached this device are now "delivered".
  await deliverPending(userId).catch((error: unknown) => logger.warn({ err: String(error) }, 'deliverPending failed'));
}

/** Register every socket event listener. Must be called synchronously on connection. */
function registerHandlers(socket: AppSocket, userId: string): void {
  socket.on('message:send', (input, ack) => {
    void respond(ack, async () => {
      const parsed = parseInput(sendSchema, input);
      return sendMessageAndBroadcast(userId, {
        chatId: parsed.chatId,
        clientId: parsed.clientId,
        type: parsed.type,
        payload: parsed.payload,
        replyToId: parsed.replyToId ?? null,
      });
    });
  });

  socket.on('message:edit', (input, ack) => {
    void respond(ack, async () => {
      const parsed = parseInput(editSchema, input);
      return editMessage(userId, parsed.messageId, parsed.text);
    });
  });

  socket.on('message:react', (input, ack) => {
    void respond(ack, async () => {
      const parsed = parseInput(reactSchema, input);
      parseInput(reactionEmojiSchema, parsed.emoji, 'Invalid reaction');
      return reactToMessage(userId, parsed.messageId, parsed.emoji);
    });
  });

  socket.on('message:delivered', (input, ack) => {
    void respond(ack ?? undefined, async () => {
      const parsed = parseInput(readSchema, input);
      await deliverMessages(userId, parsed.chatId, parsed.messageIds);
      return null;
    });
  });

  socket.on('message:read', (input, ack) => {
    void respond(ack ?? undefined, async () => {
      const parsed = parseInput(readSchema, input);
      await readMessages(userId, parsed.chatId, parsed.messageIds);
      return null;
    });
  });

  socket.on('typing:set', (input) => {
    void (async () => {
      try {
        const parsed = parseInput(typingSchema, input);
        await requireActiveMembership(parsed.chatId, userId);
        await setTyping(parsed.chatId, userId, parsed.isTyping);
        emitToChat(parsed.chatId, 'typing', { chatId: parsed.chatId, userId, isTyping: parsed.isTyping });
      } catch (error) {
        logger.debug({ err: error instanceof Error ? error.message : String(error) }, 'typing:set ignored');
      }
    })();
  });

  socket.on('presence:subscribe', (userIds) => {
    void (async () => {
      try {
        if (!Array.isArray(userIds)) return;
        const ids = Array.from(new Set(userIds.filter((id): id is string => typeof id === 'string'))).slice(0, 200);
        const targets = await prisma.user.findMany({
          where: { id: { in: ids }, deletedAt: null },
          select: { id: true, lastSeenPrivacy: true, lastSeenAt: true, deletedAt: true },
        });
        const visibility = await lastSeenVisibility(userId, targets);
        for (const target of targets) {
          const visible = visibility.get(target.id) ?? false;
          const online = visible ? await isOnline(target.id) : false;
          emitToUsers([userId], 'presence:update', {
            userId: target.id,
            online,
            lastSeenAt: visible && target.lastSeenAt ? target.lastSeenAt.toISOString() : null,
            visible,
          });
        }
      } catch (error) {
        logger.debug({ err: error instanceof Error ? error.message : String(error) }, 'presence:subscribe failed');
      }
    })();
  });

  socket.on('call:invite', (input, ack) => {
    void respond(ack, async () => {
      const parsed = parseInput(callInviteSchema, input);
      return inviteCall(userId, parsed.callId);
    });
  });

  socket.on('call:accept', (input, ack) => {
    void respond(ack ?? undefined, async () => {
      const parsed = parseInput(callIdSchema, input);
      await acceptCall(userId, parsed.callId);
      return null;
    });
  });

  socket.on('call:decline', (input, ack) => {
    void respond(ack ?? undefined, async () => {
      const parsed = parseInput(callIdSchema, input);
      await declineCall(userId, parsed.callId);
      return null;
    });
  });

  socket.on('call:end', (input, ack) => {
    void respond(ack ?? undefined, async () => {
      const parsed = parseInput(callIdSchema, input);
      await endCall(userId, parsed.callId);
      return null;
    });
  });

  socket.on('call:signal', (input, ack) => {
    void respond(ack ?? undefined, async () => {
      const parsed = parseInput(signalSchema, input);
      const signal: CallSignal = parsed.signal;
      const { signalCall } = await import('../services/calls');
      await signalCall(userId, parsed.callId, parsed.toUserId, signal);
      return null;
    });
  });
}

async function onDisconnect(socket: AppSocket, userId: string): Promise<void> {
  try {
    const { becameOffline } = await removeSocket(userId, socket.id);
    if (!becameOffline) return;
    const now = new Date();
    await prisma.user.update({ where: { id: userId }, data: { lastSeenAt: now } }).catch(() => undefined);
    await broadcastPresence(userId, false, now);
  } catch (error) {
    logger.warn({ err: error instanceof Error ? error.message : String(error) }, 'Socket disconnect handling failed');
  }
}

/* ------------------------------------------------------------------ */
/* Server factory                                                      */
/* ------------------------------------------------------------------ */

export function initSocket(httpServer: HttpServer): AppServer {
  const origins = corsOrigins();
  const io: AppServer = new Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>(httpServer, {
    cors: { origin: origins === '*' ? true : origins, methods: ['GET', 'POST'] },
    pingInterval: 25_000,
    pingTimeout: 20_000,
    maxHttpBufferSize: 1_000_000,
  });

  io.use((socket, next) => {
    void (async () => {
      try {
        const auth: Record<string, unknown> = (socket.handshake.auth ?? {}) as Record<string, unknown>;
        const headerToken = bearerFromHeader(
          typeof socket.handshake.headers.authorization === 'string' ? socket.handshake.headers.authorization : undefined,
        );
        const token = typeof auth.token === 'string' ? auth.token : headerToken;
        if (!token) {
          next(new Error('UNAUTHORIZED'));
          return;
        }
        let payload: { sub: string };
        try {
          payload = verifyAccessToken(token);
        } catch (error) {
          next(new Error(isAppError(error) && error.code === 'TOKEN_EXPIRED' ? 'TOKEN_EXPIRED' : 'UNAUTHORIZED'));
          return;
        }
        if (await isUserDisabled(payload.sub)) {
          next(new Error('UNAUTHORIZED'));
          return;
        }
        const user = await prisma.user.findUnique({ where: { id: payload.sub }, select: { id: true, deletedAt: true } });
        if (!user || user.deletedAt) {
          next(new Error('UNAUTHORIZED'));
          return;
        }
        socket.data.userId = user.id;
        next();
      } catch (error) {
        logger.warn({ err: error instanceof Error ? error.message : String(error) }, 'Socket authentication failed');
        next(new Error('UNAUTHORIZED'));
      }
    })();
  });

  io.on('connection', (socket) => {
    const userId = socket.data.userId;
    if (!userId) {
      socket.disconnect(true);
      return;
    }
    // Listeners first: a client may emit immediately after "connect" resolves.
    registerHandlers(socket, userId);
    const setup = setupConnection(socket, userId).catch((error: unknown) => {
      logger.error({ err: error instanceof Error ? error.message : String(error) }, 'Socket connection setup failed');
    });
    socket.on('disconnect', () => {
      // Wait for setup to finish so the socket id is removed from presence correctly.
      void setup.then(() => onDisconnect(socket, userId));
    });
  });

  setIo(io);
  return io;
}

export { serializeCall, AppError };
