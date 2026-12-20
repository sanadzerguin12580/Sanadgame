import { Router } from 'express';
import { LIMITS, type MessageType, type NotificationLevel } from '@chat/shared';
import { z } from 'zod';
import { asyncHandler, intQuery, paramString, stringQuery } from '../lib/http';
import { prisma } from '../lib/prisma';
import { requireAuth, userIdOf } from '../middleware/auth';
import { requireActiveMembership } from '../services/access';
import {
  addGroupMembers,
  createGroup,
  createPrivateChat,
  listChats,
  loadChatForViewer,
  removeGroupMember,
  setGroupAdmin,
  updateChatSettings,
  updateGroup,
} from '../services/chats';
import { serializeMessages } from '../services/messageDto';
import {
  deliverMessages,
  listMessages,
  readMessages,
  searchMessages,
  sendMessageAndBroadcast,
} from '../services/messages';
import { messageTypeSchema, normalizeMessagePayload, parseInput } from '../services/validation';

export const chatsRouter = Router();
chatsRouter.use(requireAuth);

const idSchema = z.string().uuid('Invalid id');

chatsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const filter = stringQuery(req.query.filter) === 'archived' ? 'archived' : 'all';
    const chats = await listChats(userIdOf(req), filter);
    res.json({ chats });
  }),
);

chatsRouter.post(
  '/private',
  asyncHandler(async (req, res) => {
    const body = parseInput(z.object({ userId: idSchema }).strict(), req.body);
    const chat = await createPrivateChat(userIdOf(req), body.userId);
    res.status(201).json({ chat });
  }),
);

chatsRouter.post(
  '/group',
  asyncHandler(async (req, res) => {
    const body = parseInput(
      z
        .object({
          name: z.string(),
          memberIds: z.array(idSchema).min(1).max(250),
          avatarMediaId: idSchema.nullable().optional(),
        })
        .strict(),
      req.body,
    );
    const chat = await createGroup(userIdOf(req), { name: body.name, memberIds: body.memberIds, avatarMediaId: body.avatarMediaId ?? null });
    res.status(201).json({ chat });
  }),
);

chatsRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const chatId = parseInput(idSchema, paramString(req.params.id), 'Invalid chat id');
    const chat = await loadChatForViewer(userIdOf(req), chatId);
    res.json({ chat });
  }),
);

chatsRouter.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const chatId = parseInput(idSchema, paramString(req.params.id), 'Invalid chat id');
    const body = parseInput(
      z.object({ name: z.string().optional(), avatarMediaId: idSchema.nullable().optional() }).strict(),
      req.body,
    );
    const chat = await updateGroup(userIdOf(req), chatId, body);
    res.json({ chat });
  }),
);

chatsRouter.post(
  '/:id/members',
  asyncHandler(async (req, res) => {
    const chatId = parseInput(idSchema, paramString(req.params.id), 'Invalid chat id');
    const body = parseInput(z.object({ userIds: z.array(idSchema).min(1).max(250) }).strict(), req.body);
    const chat = await addGroupMembers(userIdOf(req), chatId, body.userIds);
    res.json({ chat });
  }),
);

chatsRouter.delete(
  '/:id/members/:userId',
  asyncHandler(async (req, res) => {
    const chatId = parseInput(idSchema, paramString(req.params.id), 'Invalid chat id');
    const targetId = parseInput(idSchema, paramString(req.params.userId), 'Invalid user id');
    await removeGroupMember(userIdOf(req), chatId, targetId);
    res.json({ ok: true });
  }),
);

chatsRouter.post(
  '/:id/admins',
  asyncHandler(async (req, res) => {
    const chatId = parseInput(idSchema, paramString(req.params.id), 'Invalid chat id');
    const body = parseInput(z.object({ userId: idSchema }).strict(), req.body);
    const chat = await setGroupAdmin(userIdOf(req), chatId, body.userId, true);
    res.json({ chat });
  }),
);

chatsRouter.delete(
  '/:id/admins/:userId',
  asyncHandler(async (req, res) => {
    const chatId = parseInput(idSchema, paramString(req.params.id), 'Invalid chat id');
    const targetId = parseInput(idSchema, paramString(req.params.userId), 'Invalid user id');
    const chat = await setGroupAdmin(userIdOf(req), chatId, targetId, false);
    res.json({ chat });
  }),
);

const settingsSchema = z
  .object({
    isPinned: z.boolean().optional(),
    isArchived: z.boolean().optional(),
    isMuted: z.boolean().optional(),
    mutedUntil: z.string().datetime().nullable().optional(),
    notificationLevel: z.enum(['ALL', 'MENTIONS', 'NONE']).optional(),
  })
  .strict();

chatsRouter.patch(
  '/:id/settings',
  asyncHandler(async (req, res) => {
    const chatId = parseInput(idSchema, paramString(req.params.id), 'Invalid chat id');
    const body = parseInput(settingsSchema, req.body);
    const chat = await updateChatSettings(userIdOf(req), chatId, { ...body, notificationLevel: body.notificationLevel as NotificationLevel | undefined });
    res.json({ chat });
  }),
);

const messageIdsSchema = z.object({ messageIds: z.array(idSchema).min(1).max(200) }).strict();

chatsRouter.post(
  '/:id/read',
  asyncHandler(async (req, res) => {
    const chatId = parseInput(idSchema, paramString(req.params.id), 'Invalid chat id');
    const body = parseInput(messageIdsSchema, req.body);
    await readMessages(userIdOf(req), chatId, body.messageIds);
    res.json({ ok: true });
  }),
);

chatsRouter.post(
  '/:id/delivered',
  asyncHandler(async (req, res) => {
    const chatId = parseInput(idSchema, paramString(req.params.id), 'Invalid chat id');
    const body = parseInput(messageIdsSchema, req.body);
    await deliverMessages(userIdOf(req), chatId, body.messageIds);
    res.json({ ok: true });
  }),
);

chatsRouter.get(
  '/:id/messages',
  asyncHandler(async (req, res) => {
    const chatId = parseInput(idSchema, paramString(req.params.id), 'Invalid chat id');
    const beforeRaw = stringQuery(req.query.before);
    const before = beforeRaw.length > 0 ? parseInput(idSchema, beforeRaw, 'Invalid cursor') : null;
    const limit = intQuery(req.query.limit, LIMITS.MESSAGE_PAGE_SIZE, 1, LIMITS.MAX_PAGE_SIZE);
    const page = await listMessages(userIdOf(req), chatId, before, limit);
    res.json(page);
  }),
);

const sendMessageSchema = z
  .object({
    clientId: z.string().min(8).max(80),
    type: messageTypeSchema,
    payload: z.unknown(),
    replyToId: idSchema.nullable().optional(),
  })
  .strict();

/** REST fallback for sending (also used by notification inline-reply handlers). */
chatsRouter.post(
  '/:id/messages',
  asyncHandler(async (req, res) => {
    const chatId = parseInput(idSchema, paramString(req.params.id), 'Invalid chat id');
    const body = parseInput(sendMessageSchema, req.body);
    const payload = normalizeMessagePayload(body.type, body.payload);
    const message = await sendMessageAndBroadcast(userIdOf(req), {
      chatId,
      clientId: body.clientId,
      type: body.type,
      payload,
      replyToId: body.replyToId ?? null,
    });
    res.status(201).json({ message });
  }),
);

chatsRouter.get(
  '/:id/search',
  asyncHandler(async (req, res) => {
    const chatId = parseInput(idSchema, paramString(req.params.id), 'Invalid chat id');
    const q = stringQuery(req.query.q).slice(0, 100);
    const messages = await searchMessages(userIdOf(req), chatId, q);
    res.json({ messages });
  }),
);

const MEDIA_FILTER_TYPES: Record<string, MessageType[]> = {
  image: ['IMAGE'],
  video: ['VIDEO'],
  audio: ['AUDIO'],
  document: ['DOCUMENT'],
  media: ['IMAGE', 'VIDEO', 'AUDIO', 'DOCUMENT'],
  sticker: ['STICKER'],
};

/** Shared media gallery for a chat, newest first. */
chatsRouter.get(
  '/:id/media',
  asyncHandler(async (req, res) => {
    const userId = userIdOf(req);
    const chatId = parseInput(idSchema, paramString(req.params.id), 'Invalid chat id');
    await requireActiveMembership(chatId, userId);
    const filter = stringQuery(req.query.type) || 'media';
    const types = MEDIA_FILTER_TYPES[filter] ?? MEDIA_FILTER_TYPES.media;
    const beforeRaw = stringQuery(req.query.before);
    const before = beforeRaw.length > 0 ? parseInput(idSchema, beforeRaw, 'Invalid cursor') : null;
    const limit = intQuery(req.query.limit, 40, 1, 100);
    const cursor = before ? await prisma.message.findUnique({ where: { id: before }, select: { id: true, chatId: true, createdAt: true } }) : null;
    const rows = await prisma.message.findMany({
      where: {
        chatId,
        type: { in: types ?? ['IMAGE'] },
        deletedAt: null,
        deletedBy: { none: { userId } },
        ...(cursor && cursor.chatId === chatId
          ? { OR: [{ createdAt: { lt: cursor.createdAt } }, { createdAt: cursor.createdAt, id: { lt: cursor.id } }] }
          : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      include: { sender: true, reactions: true, receipts: true, replyTo: { include: { sender: true } } },
    });
    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    const items = await serializeMessages(userId, page);
    const last = page[page.length - 1];
    res.json({ items, nextCursor: hasMore && last ? last.id : null, hasMore });
  }),
);
