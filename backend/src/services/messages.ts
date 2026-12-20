import { randomUUID } from 'crypto';
import type { Chat } from '@prisma/client';
import {
  LIMITS,
  type MessageDTO,
  type MessagePayload,
  type MessageType,
  type ReactionDTO,
} from '@chat/shared';
import { encryptJson } from '../lib/crypto';
import { AppError, badRequest, conflict, forbidden, notFound } from '../lib/errors';
import { logger } from '../lib/logger';
import { onlineAmong } from '../lib/presence';
import { prisma } from '../lib/prisma';
import { emitToChat, emitToUser } from '../realtime/bus';
import { getActiveMemberIds, requireActiveMembership } from './access';
import { decryptPayload, loadMessageWithRelations, messageInclude, serializeMessage, serializeMessages, type MessageWithRelations } from './messageDto';
import { notifyNewMessage, logNotificationFailure } from './notifications';
import { buildStickerPayload, findStickerForSend, recordStickerUse } from './stickers';
import { isBlockedBetween } from './users';
import { mediaKindForMessageType, normalizeMessagePayload, parseInput, reactionEmojiSchema, textField } from './validation';

const CLIENT_ID_PATTERN = /^[A-Za-z0-9_-]{8,80}$/;

export interface SendMessageInput {
  chatId: string;
  clientId: string;
  type: MessageType;
  payload: unknown;
  replyToId?: string | null;
}

/* ------------------------------------------------------------------ */
/* Sending                                                             */
/* ------------------------------------------------------------------ */

/** Validate media references against stored Media rows and return a canonical payload. */
async function canonicalizePayload(type: MessageType, payload: MessagePayload): Promise<MessagePayload> {
  if (type === 'STICKER') {
    const stickerId = payload.sticker?.stickerId;
    if (!stickerId) throw badRequest('VALIDATION_ERROR', 'A sticker message needs a sticker');
    const sticker = await findStickerForSend(stickerId);
    if (!sticker) throw badRequest('VALIDATION_ERROR', 'Sticker not found');
    return { sticker: buildStickerPayload(sticker) };
  }

  const expectedKind = mediaKindForMessageType(type);
  if (expectedKind) {
    const ref = payload.media;
    if (!ref) throw badRequest('VALIDATION_ERROR', 'Media is required for this message type');
    const media = await prisma.media.findUnique({ where: { id: ref.mediaId } });
    if (!media) throw badRequest('VALIDATION_ERROR', 'Attachment not found. Upload it again.');
    if (media.kind !== expectedKind) throw badRequest('VALIDATION_ERROR', 'The attachment does not match the message type');
    const canonical = {
      ...payload,
      media: {
        mediaId: media.id,
        mime: media.mime,
        size: media.size,
        kind: media.kind,
        ...(ref.name ?? media.name ? { name: ref.name ?? media.name ?? undefined } : {}),
        ...(media.width ? { width: media.width } : {}),
        ...(media.height ? { height: media.height } : {}),
        ...(ref.durationMs !== undefined ? { durationMs: ref.durationMs } : media.durationMs !== null ? { durationMs: media.durationMs } : {}),
        ...(ref.waveform && ref.waveform.length > 0 ? { waveform: ref.waveform } : Array.isArray(media.waveform) ? { waveform: media.waveform as number[] } : {}),
      },
    };
    if (type === 'AUDIO' && canonical.media.durationMs !== undefined && canonical.media.durationMs > LIMITS.VOICE_NOTE_MAX_MS) {
      throw badRequest('VALIDATION_ERROR', 'Voice messages can be at most 5 minutes long');
    }
    return canonical;
  }
  return payload;
}

async function assertCanSend(chat: Chat, userId: string): Promise<string[]> {
  const memberIds = await getActiveMemberIds(chat.id);
  if (!memberIds.includes(userId)) throw forbidden('You are not a member of this chat');
  if (chat.type === 'PRIVATE') {
    const others = memberIds.filter((id) => id !== userId);
    const other = others[0];
    if (other) {
      const blocked = await isBlockedBetween(userId, other);
      if (blocked) throw new AppError(403, 'BLOCKED', 'You cannot message this user');
    }
  }
  return memberIds;
}

interface SendResult {
  dto: MessageDTO;
  created: boolean;
  chat: Chat;
  memberIds: string[];
  senderName: string;
}

/** Core send routine shared by the socket handler and the REST fallback. */
export async function sendMessage(userId: string, input: SendMessageInput): Promise<SendResult> {
  if (!CLIENT_ID_PATTERN.test(input.clientId)) {
    throw badRequest('VALIDATION_ERROR', 'Invalid clientId. Use 8 to 80 letters, digits, "-" or "_".');
  }
  const { chat } = await requireActiveMembership(input.chatId, userId);
  const memberIds = await assertCanSend(chat, userId);

  const rawPayload = normalizeMessagePayload(input.type, input.payload);
  const payload = await canonicalizePayload(input.type, rawPayload);

  // Idempotency: the same clientId in the same chat returns the stored message.
  const existing = await prisma.message.findUnique({
    where: { chatId_clientId: { chatId: chat.id, clientId: input.clientId } },
    include: messageInclude,
  });
  if (existing) {
    const senderName = existing.sender.name;
    return { dto: await serializeMessage(userId, existing), created: false, chat, memberIds, senderName };
  }

  let replyToId: string | null = null;
  if (input.replyToId) {
    const parent = await prisma.message.findUnique({ where: { id: input.replyToId }, select: { id: true, chatId: true } });
    if (parent && parent.chatId === chat.id) replyToId = parent.id;
  }

  const others = memberIds.filter((id) => id !== userId);
  const online = await onlineAmong(others);
  const now = new Date();
  const ciphertext = encryptJson(payload);

  let created: MessageWithRelations;
  try {
    created = await prisma.message.create({
      data: {
        chatId: chat.id,
        senderId: userId,
        clientId: input.clientId,
        type: input.type,
        ciphertext,
        replyToId,
        receipts: {
          create: others.map((otherId) => ({ userId: otherId, deliveredAt: online.has(otherId) ? now : null })),
        },
      },
      include: messageInclude,
    });
  } catch (error) {
    // A concurrent retry with the same clientId hit the unique constraint.
    const retry = await prisma.message.findUnique({
      where: { chatId_clientId: { chatId: chat.id, clientId: input.clientId } },
      include: messageInclude,
    });
    if (retry) {
      return { dto: await serializeMessage(userId, retry), created: false, chat, memberIds, senderName: retry.sender.name };
    }
    throw error;
  }

  // Sender has seen their own message; keep the chat at the top of the list.
  await prisma.$transaction([
    prisma.chat.update({ where: { id: chat.id }, data: { updatedAt: created.createdAt } }),
    prisma.chatMember.update({
      where: { chatId_userId: { chatId: chat.id, userId } },
      data: { lastReadAt: created.createdAt },
    }),
  ]);

  if (input.type === 'STICKER' && payload.sticker) {
    await recordStickerUse(userId, payload.sticker.stickerId).catch(() => undefined);
  }

  const dto = await serializeMessage(userId, created);
  return { dto, created: true, chat, memberIds, senderName: created.sender.name };
}

function encryptPayload(payload: MessagePayload): string {
  return encryptJson(payload);
}

/** Send a message and fan it out through sockets and push notifications. */
export async function sendMessageAndBroadcast(userId: string, input: SendMessageInput): Promise<MessageDTO> {
  const result = await sendMessage(userId, input);
  if (result.created) {
    emitToChat(result.chat.id, 'message:new', result.dto);
    notifyNewMessage({
      chat: result.chat,
      memberIds: result.memberIds,
      senderId: userId,
      senderName: result.senderName,
      messageId: result.dto.id,
      type: result.dto.type,
      payload: result.dto.payload,
    }).catch(logNotificationFailure);
  }
  return result.dto;
}

/* ------------------------------------------------------------------ */
/* Editing / deleting                                                  */
/* ------------------------------------------------------------------ */

export async function editMessage(userId: string, messageId: string, rawText: string): Promise<MessageDTO> {
  const message = await loadMessageWithRelations(messageId);
  if (!message) throw notFound('Message not found');
  await requireActiveMembership(message.chatId, userId);
  if (message.senderId !== userId) throw forbidden('You can only edit your own messages');
  if (message.deletedAt) throw conflict('This message was deleted');
  if (message.type !== 'TEXT') throw badRequest('VALIDATION_ERROR', 'Only text messages can be edited');
  const age = Date.now() - message.createdAt.getTime();
  if (age > LIMITS.EDIT_WINDOW_MS) {
    throw new AppError(400, 'EDIT_WINDOW_PASSED', 'Messages can only be edited within 15 minutes');
  }
  const text = parseInput(textField(1, LIMITS.MESSAGE_TEXT_MAX, 'Message text'), rawText);
  const payload = decryptPayload(message.ciphertext);
  const updated = await prisma.message.update({
    where: { id: message.id },
    data: { ciphertext: encryptPayload({ ...payload, text }), editedAt: new Date() },
    include: messageInclude,
  });
  const dto = await serializeMessage(userId, updated);
  emitToChat(message.chatId, 'message:updated', { chatId: message.chatId, message: dto });
  return dto;
}

export async function deleteMessage(userId: string, messageId: string, scope: 'me' | 'everyone'): Promise<{ deletedForEveryone: boolean }> {
  const message = await prisma.message.findUnique({ where: { id: messageId } });
  if (!message) throw notFound('Message not found');
  await requireActiveMembership(message.chatId, userId);

  if (scope === 'me') {
    await prisma.messageDeletion.upsert({
      where: { userId_messageId: { userId, messageId } },
      create: { userId, messageId },
      update: {},
    });
    emitToUser(userId, 'message:deleted', { chatId: message.chatId, messageId, deletedForEveryone: false, deletedBy: userId });
    return { deletedForEveryone: false };
  }

  if (message.senderId !== userId) throw forbidden('You can only delete your own messages for everyone');
  if (!message.deletedAt) {
    await prisma.message.update({
      where: { id: message.id },
      data: { deletedAt: new Date(), ciphertext: encryptPayload({}), replyToId: message.replyToId },
    });
    emitToChat(message.chatId, 'message:deleted', { chatId: message.chatId, messageId, deletedForEveryone: true, deletedBy: userId });
  }
  return { deletedForEveryone: true };
}

/* ------------------------------------------------------------------ */
/* Reactions                                                           */
/* ------------------------------------------------------------------ */

export async function reactToMessage(userId: string, messageId: string, rawEmoji: unknown): Promise<ReactionDTO[]> {
  const message = await prisma.message.findUnique({ where: { id: messageId }, select: { id: true, chatId: true, deletedAt: true } });
  if (!message) throw notFound('Message not found');
  await requireActiveMembership(message.chatId, userId);
  if (message.deletedAt) throw conflict('This message was deleted');
  const emoji = parseInput(reactionEmojiSchema, rawEmoji, 'Invalid reaction');

  await prisma.messageReaction.upsert({
    where: { messageId_userId: { messageId, userId } },
    create: { messageId, userId, emoji },
    update: { emoji },
  });

  const updated = await loadMessageWithRelations(messageId);
  if (!updated) throw notFound('Message not found');
  const dto = await serializeMessage(userId, updated);
  emitToChat(message.chatId, 'message:updated', { chatId: message.chatId, message: dto });
  return dto.reactions;
}

export async function removeReaction(userId: string, messageId: string): Promise<ReactionDTO[]> {
  const message = await prisma.message.findUnique({ where: { id: messageId }, select: { id: true, chatId: true } });
  if (!message) throw notFound('Message not found');
  await requireActiveMembership(message.chatId, userId);
  await prisma.messageReaction.deleteMany({ where: { messageId, userId } });
  const updated = await loadMessageWithRelations(messageId);
  if (!updated) throw notFound('Message not found');
  const dto = await serializeMessage(userId, updated);
  emitToChat(message.chatId, 'message:updated', { chatId: message.chatId, message: dto });
  return dto.reactions;
}

/* ------------------------------------------------------------------ */
/* Starring                                                            */
/* ------------------------------------------------------------------ */

export async function setStarred(userId: string, messageId: string, starred: boolean): Promise<void> {
  const message = await prisma.message.findUnique({ where: { id: messageId }, select: { id: true, chatId: true } });
  if (!message) throw notFound('Message not found');
  await requireActiveMembership(message.chatId, userId);
  if (starred) {
    await prisma.starredMessage.upsert({
      where: { userId_messageId: { userId, messageId } },
      create: { userId, messageId },
      update: {},
    });
  } else {
    await prisma.starredMessage.deleteMany({ where: { userId, messageId } });
  }
}

export async function listStarred(userId: string, limit = 100): Promise<MessageDTO[]> {
  const rows = await prisma.starredMessage.findMany({
    where: { userId, message: { deletedAt: null, chat: { members: { some: { userId, leftAt: null } } } } },
    orderBy: { createdAt: 'desc' },
    take: limit,
    include: { message: { include: messageInclude } },
  });
  const dtos = await serializeMessages(userId, rows.map((row) => row.message));
  return dtos.map((dto) => ({ ...dto, starred: true }));
}

/* ------------------------------------------------------------------ */
/* Forwarding                                                          */
/* ------------------------------------------------------------------ */

export async function forwardMessages(userId: string, messageIds: string[], targetChatIds: string[]): Promise<MessageDTO[]> {
  const uniqueMessageIds = Array.from(new Set(messageIds)).slice(0, 20);
  const uniqueChatIds = Array.from(new Set(targetChatIds)).slice(0, 10);
  if (uniqueMessageIds.length === 0 || uniqueChatIds.length === 0) {
    throw badRequest('VALIDATION_ERROR', 'Choose at least one message and one chat');
  }
  for (const chatId of uniqueChatIds) await requireActiveMembership(chatId, userId);
  for (const chatId of uniqueChatIds) {
    const chat = await prisma.chat.findUnique({ where: { id: chatId } });
    if (chat) await assertCanSend(chat, userId);
  }

  const sources = await prisma.message.findMany({
    where: {
      id: { in: uniqueMessageIds },
      deletedAt: null,
      deletedBy: { none: { userId } },
      chat: { members: { some: { userId, leftAt: null } } },
    },
    include: messageInclude,
  });
  const byId = new Map(sources.map((source) => [source.id, source]));
  const results: MessageDTO[] = [];

  for (const chatId of uniqueChatIds) {
    for (const messageId of uniqueMessageIds) {
      const source = byId.get(messageId);
      if (!source) continue;
      const payload = decryptPayload(source.ciphertext);
      const normalized = await canonicalizePayload(source.type, payload);
      const created = await prisma.message.create({
        data: {
          chatId,
          senderId: userId,
          clientId: `fwd-${randomUUID()}`,
          type: source.type,
          ciphertext: encryptPayload(normalized),
          forwardedFromId: source.id,
        },
        include: messageInclude,
      });
      const result = await sendForwarded(created, chatId);
      results.push(result);
    }
  }
  return results;
}

async function sendForwarded(message: MessageWithRelations, chatId: string): Promise<MessageDTO> {
  const chat = await prisma.chat.findUnique({ where: { id: chatId } });
  if (!chat) throw notFound('Chat not found');
  const memberIds = await getActiveMemberIds(chatId);
  await prisma.chat.update({ where: { id: chatId }, data: { updatedAt: message.createdAt } });
  const dto = await serializeMessage(message.senderId, message);
  emitToChat(chatId, 'message:new', dto);
  notifyNewMessage({
    chat,
    memberIds,
    senderId: message.senderId,
    senderName: message.sender.name,
    messageId: message.id,
    type: message.type,
    payload: dto.payload,
  }).catch(logNotificationFailure);
  return dto;
}

/* ------------------------------------------------------------------ */
/* History / search                                                    */
/* ------------------------------------------------------------------ */

export interface MessagePage {
  items: MessageDTO[];
  nextCursor: string | null;
  hasMore: boolean;
}

/** Cursor pagination for chat history. Items are newest first. */
export async function listMessages(userId: string, chatId: string, before: string | null, limit: number): Promise<MessagePage> {
  await requireActiveMembership(chatId, userId);

  let cursorFilter: Record<string, unknown> = {};
  if (before) {
    const cursor = await prisma.message.findUnique({ where: { id: before }, select: { id: true, chatId: true, createdAt: true } });
    if (cursor && cursor.chatId === chatId) {
      cursorFilter = {
        OR: [
          { createdAt: { lt: cursor.createdAt } },
          { createdAt: cursor.createdAt, id: { lt: cursor.id } },
        ],
      };
    }
  }

  const rows = await prisma.message.findMany({
    where: { chatId, deletedBy: { none: { userId } }, ...cursorFilter },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit + 1,
    include: messageInclude,
  });
  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  const starred = await prisma.starredMessage.findMany({
    where: { userId, messageId: { in: page.map((row) => row.id) } },
    select: { messageId: true },
  });
  const items = await serializeMessages(userId, page, new Set(starred.map((row) => row.messageId)));

  // Messages from other members that reached this device are now delivered.
  const undelivered = page
    .filter((row) => row.senderId !== userId && row.receipts.some((receipt) => receipt.userId === userId && receipt.deliveredAt === null))
    .map((row) => row.id);
  if (undelivered.length > 0) {
    void deliverMessages(userId, chatId, undelivered).catch(logNotificationFailure);
  }

  return { items, nextCursor: hasMore && page.length > 0 ? page[page.length - 1]?.id ?? null : null, hasMore };
}

/** Search decrypted text inside one chat (last 1000 messages). */
export async function searchMessages(userId: string, chatId: string, query: string): Promise<MessageDTO[]> {
  await requireActiveMembership(chatId, userId);
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) return [];
  const rows = await prisma.message.findMany({
    where: { chatId, deletedBy: { none: { userId } }, deletedAt: null },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: 1000,
    include: messageInclude,
  });
  const matches = rows.filter((row) => {
    const payload = decryptPayload(row.ciphertext);
    return (payload.text ?? '').toLowerCase().includes(needle) || (payload.contact?.name ?? '').toLowerCase().includes(needle) || (payload.location?.address ?? '').toLowerCase().includes(needle);
  });
  return serializeMessages(userId, matches.slice(0, 50));
}

/* ------------------------------------------------------------------ */
/* Receipts                                                            */
/* ------------------------------------------------------------------ */

function idsBelongingToChat(chatId: string, messageIds: string[]): Promise<Array<{ id: string; senderId: string }>> {
  return prisma.message.findMany({
    where: { chatId, id: { in: messageIds } },
    select: { id: true, senderId: true },
  }).then((rows) => rows.map((row) => ({ id: row.id, senderId: row.senderId })));
}

/** Mark messages as delivered to a member's device. */
export async function deliverMessages(userId: string, chatId: string, rawMessageIds: string[]): Promise<void> {
  await requireActiveMembership(chatId, userId);
  const messageIds = Array.from(new Set(rawMessageIds)).slice(0, 200);
  const rows = (await idsBelongingToChat(chatId, messageIds)).filter((row) => row.senderId !== userId);
  if (rows.length === 0) return;
  const ids = rows.map((row) => row.id);
  const now = new Date();
  await prisma.messageReceipt.createMany({
    data: ids.map((messageId) => ({ messageId, userId, deliveredAt: now })),
    skipDuplicates: true,
  });
  const pending = await prisma.messageReceipt.findMany({
    where: { userId, messageId: { in: ids }, deliveredAt: null },
    select: { id: true },
  });
  if (pending.length > 0) {
    await prisma.messageReceipt.updateMany({ where: { id: { in: pending.map((row) => row.id) } }, data: { deliveredAt: now } });
    emitToChat(chatId, 'receipt:update', { chatId, messageIds: ids, userId, status: 'delivered', at: now.toISOString() });
  }
}

/** Mark messages as read and advance the member's read cursor. */
export async function readMessages(userId: string, chatId: string, rawMessageIds: string[]): Promise<void> {
  await requireActiveMembership(chatId, userId);
  const messageIds = Array.from(new Set(rawMessageIds)).slice(0, 200);
  const rows = (await idsBelongingToChat(chatId, messageIds)).filter((row) => row.senderId !== userId);
  const now = new Date();
  await prisma.chatMember.update({
    where: { chatId_userId: { chatId, userId } },
    data: { lastReadAt: now },
  });
  if (rows.length === 0) return;
  const ids = rows.map((row) => row.id);

  const user = await prisma.user.findUnique({ where: { id: userId }, select: { settings: { select: { readReceiptsEnabled: true } } } });
  const sendReadReceipts = user?.settings?.readReceiptsEnabled ?? true;

  await prisma.messageReceipt.createMany({
    data: ids.map((messageId) => ({ messageId, userId, deliveredAt: now, ...(sendReadReceipts ? { readAt: now } : {}) })),
    skipDuplicates: true,
  });
  if (sendReadReceipts) {
    await prisma.messageReceipt.updateMany({ where: { userId, messageId: { in: ids }, deliveredAt: null }, data: { deliveredAt: now } });
    const unread = await prisma.messageReceipt.findMany({ where: { userId, messageId: { in: ids }, readAt: null }, select: { id: true } });
    if (unread.length > 0) {
      await prisma.messageReceipt.updateMany({ where: { id: { in: unread.map((row) => row.id) } }, data: { readAt: now } });
      emitToChat(chatId, 'receipt:update', { chatId, messageIds: ids, userId, status: 'read', at: now.toISOString() });
    }
  }
}

/** Called when a socket connects: deliver every pending receipt for this user. */
export async function deliverPending(userId: string): Promise<void> {
  const pending = await prisma.messageReceipt.findMany({
    where: {
      userId,
      deliveredAt: null,
      message: {
        senderId: { not: userId },
        deletedAt: null,
        chat: { members: { some: { userId, leftAt: null } } },
      },
    },
    select: { id: true, messageId: true, message: { select: { chatId: true } } },
    take: 2000,
  });
  if (pending.length === 0) return;
  const now = new Date();
  await prisma.messageReceipt.updateMany({ where: { id: { in: pending.map((row) => row.id) } }, data: { deliveredAt: now } });
  const byChat = new Map<string, string[]>();
  for (const row of pending) {
    const list = byChat.get(row.message.chatId) ?? [];
    list.push(row.messageId);
    byChat.set(row.message.chatId, list);
  }
  for (const [chatId, messageIds] of byChat) {
    emitToChat(chatId, 'receipt:update', { chatId, messageIds, userId, status: 'delivered', at: now.toISOString() });
  }
}

export { logger as messagesLogger };
