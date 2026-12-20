import { Router } from 'express';
import { LIMITS } from '@chat/shared';
import { z } from 'zod';
import { badRequest, notFound } from '../lib/errors';
import { asyncHandler, intQuery, stringQuery } from '../lib/http';
import { rateLimit } from '../lib/rateLimit';
import { prisma } from '../lib/prisma';
import { requireAuth, userIdOf } from '../middleware/auth';
import { emitToUsers } from '../realtime/bus';
import { broadcastChat } from '../services/chats';
import { logger } from '../lib/logger';
import {
  contactUserIds,
  serializeUser,
  serializeUserSummaries,
  serializeUserSummary,
  userWithSettingsInclude,
} from '../services/users';
import { normalizePhone, parseInput, phoneSchema, textField, optionalTextField } from '../services/validation';
import { LAST_SEEN_PRIVACIES, THEME_PREFERENCES, LANGUAGES, type ContactDTO } from '@chat/shared';

export const usersRouter = Router();
usersRouter.use(requireAuth);

const updateMeSchema = z
  .object({
    name: textField(1, LIMITS.NAME_MAX, 'Name').optional(),
    bio: optionalTextField(LIMITS.BIO_MAX, 'Bio'),
    avatarMediaId: z.string().uuid().nullable().optional(),
    lastSeenPrivacy: z.enum(LAST_SEEN_PRIVACIES).optional(),
    settings: z
      .object({
        pushEnabled: z.boolean().optional(),
        showPreview: z.boolean().optional(),
        storyNotifications: z.boolean().optional(),
        groupNotifications: z.boolean().optional(),
        readReceiptsEnabled: z.boolean().optional(),
        language: z.enum(LANGUAGES).optional(),
        theme: z.enum(THEME_PREFERENCES).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

usersRouter.get(
  '/me',
  asyncHandler(async (req, res) => {
    const userId = userIdOf(req);
    const user = await prisma.user.findUnique({ where: { id: userId }, include: userWithSettingsInclude });
    if (!user || user.deletedAt) throw notFound('User not found');
    res.json({ user: serializeUser(user) });
  }),
);

usersRouter.patch(
  '/me',
  asyncHandler(async (req, res) => {
    const userId = userIdOf(req);
    const body = parseInput(updateMeSchema, req.body);
    const current = await prisma.user.findUnique({ where: { id: userId } });
    if (!current || current.deletedAt) throw notFound('User not found');

    if (body.avatarMediaId) {
      const media = await prisma.media.findUnique({ where: { id: body.avatarMediaId } });
      if (!media || media.ownerId !== userId || (media.kind !== 'AVATAR' && media.kind !== 'IMAGE')) {
        throw badRequest('VALIDATION_ERROR', 'Profile photo not found. Upload it again.');
      }
    }

    const userData: { name?: string; bio?: string; avatarMediaId?: string | null; lastSeenPrivacy?: (typeof LAST_SEEN_PRIVACIES)[number] } = {};
    if (body.name !== undefined) userData.name = body.name;
    if (body.bio !== undefined) userData.bio = body.bio;
    if (body.avatarMediaId !== undefined) userData.avatarMediaId = body.avatarMediaId;
    if (body.lastSeenPrivacy !== undefined) userData.lastSeenPrivacy = body.lastSeenPrivacy;
    if (Object.keys(userData).length > 0) {
      await prisma.user.update({ where: { id: userId }, data: userData });
    }
    if (body.settings && Object.keys(body.settings).length > 0) {
      await prisma.userSettings.upsert({
        where: { userId },
        create: { userId, ...body.settings },
        update: body.settings,
      });
    }

    const updated = await prisma.user.findUniqueOrThrow({ where: { id: userId }, include: userWithSettingsInclude });
    const dto = serializeUser(updated);

    // Tell chat partners about visible profile changes.
    const memberRows = await prisma.chatMember.findMany({ where: { userId, leftAt: null }, select: { chatId: true } });
    if (memberRows.length > 0) {
      const chatIds = memberRows.map((row) => row.chatId);
      const partners = await prisma.chatMember.findMany({ where: { chatId: { in: chatIds }, leftAt: null, userId: { not: userId } }, select: { userId: true, chatId: true } });
      const partnerIds = Array.from(new Set(partners.map((partner) => partner.userId)));
      emitToUsers(partnerIds, 'user:updated', dto);
      const profileChanged = body.name !== undefined || body.bio !== undefined || body.avatarMediaId !== undefined;
      if (profileChanged) {
        for (const chatId of chatIds) await broadcastChat(chatId, 'chat:updated');
      }
    }
    res.json({ user: dto });
  }),
);

const searchQuerySchema = z.object({ q: z.string().max(100).optional(), limit: z.number().int().min(1).max(50).optional() });

usersRouter.get(
  '/search',
  rateLimit({ name: 'user-search', windowSeconds: 60, max: 120, key: (req) => req.userId ?? 'anon' }),
  asyncHandler(async (req, res) => {
    const userId = userIdOf(req);
    const query = parseInput(searchQuerySchema, { q: stringQuery(req.query.q), limit: intQuery(req.query.limit, 20, 1, 50) });
    const q = (query.q ?? '').trim();
    const limit = query.limit ?? 20;
    if (q.length === 0) {
      res.json({ users: [] });
      return;
    }
    const digitsOnly = q.replace(/[^\d+]/g, '');
    const users = await prisma.user.findMany({
      where: {
        deletedAt: null,
        id: { not: userId },
        OR: [
          { name: { contains: q, mode: 'insensitive' } },
          ...(digitsOnly.length >= 5 ? [{ phone: { contains: digitsOnly.startsWith('+') ? digitsOnly : `+${digitsOnly}` } }] : []),
        ],
      },
      take: limit,
      orderBy: { name: 'asc' },
    });
    const summaries = await serializeUserSummaries(userId, users);
    res.json({ users: users.map((user) => summaries.get(user.id)).filter((summary): summary is NonNullable<typeof summary> => Boolean(summary)) });
  }),
);

usersRouter.get(
  '/contacts',
  asyncHandler(async (req, res) => {
    const userId = userIdOf(req);
    const contacts = await prisma.contact.findMany({
      where: { ownerId: userId, contactUser: { deletedAt: null } },
      include: { contactUser: true },
      orderBy: { createdAt: 'asc' },
    });
    const summaries = await serializeUserSummaries(userId, contacts.map((contact) => contact.contactUser));
    const result: ContactDTO[] = contacts.map((contact) => ({
      user: summaries.get(contact.contactUserId) ?? { id: contact.contactUserId, name: contact.contactUser.name, avatarMediaId: contact.contactUser.avatarMediaId, showLastSeen: false, lastSeenAt: null },
      ...(contact.phoneName ? { phoneName: contact.phoneName } : {}),
      isRegistered: true,
    }));
    res.json({ contacts: result });
  }),
);

const syncContactsSchema = z
  .object({
    contacts: z
      .array(z.object({ phone: z.string().min(5).max(24), name: optionalTextField(80, 'Contact name') }).strict())
      .max(1000),
  })
  .strict();

usersRouter.post(
  '/contacts/sync',
  rateLimit({ name: 'contacts-sync', windowSeconds: 3600, max: 30, key: (req) => req.userId ?? 'anon' }),
  asyncHandler(async (req, res) => {
    const userId = userIdOf(req);
    const body = parseInput(syncContactsSchema, req.body);
    const parsed: Array<{ phone: string; name?: string }> = [];
    for (const entry of body.contacts) {
      const phone = normalizePhone(entry.phone);
      try {
        parsed.push({ phone: parseInput(phoneSchema, phone), ...(entry.name ? { name: entry.name } : {}) });
      } catch {
        // Skip malformed numbers instead of failing the whole sync.
      }
    }
    const byPhone = new Map(parsed.map((entry) => [entry.phone, entry.name]));
    const users = await prisma.user.findMany({ where: { phone: { in: Array.from(byPhone.keys()) }, deletedAt: null, id: { not: userId } } });

    for (const user of users) {
      const phoneName = byPhone.get(user.phone);
      await prisma.contact.upsert({
        where: { ownerId_contactUserId: { ownerId: userId, contactUserId: user.id } },
        create: { ownerId: userId, contactUserId: user.id, phoneName: phoneName ?? null },
        update: { phoneName: phoneName ?? null },
      });
    }
    const summaryMap = await serializeUserSummaries(userId, users);
    const contacts: ContactDTO[] = users.map((user) => ({
      user: summaryMap.get(user.id) ?? { id: user.id, name: user.name, avatarMediaId: user.avatarMediaId, showLastSeen: false, lastSeenAt: null },
      ...(byPhone.get(user.phone) ? { phoneName: byPhone.get(user.phone) } : {}),
      isRegistered: true,
    }));
    res.json({ contacts, matchedCount: contacts.length });
  }),
);

usersRouter.get(
  '/blocked',
  asyncHandler(async (req, res) => {
    const userId = userIdOf(req);
    const blocks = await prisma.block.findMany({ where: { blockerId: userId }, include: { blocked: true }, orderBy: { createdAt: 'desc' } });
    const summaries = await serializeUserSummaries(userId, blocks.map((block) => block.blocked));
    res.json({
      users: blocks.map((block) => summaries.get(block.blockedId) ?? { id: block.blockedId, name: block.blocked.name, avatarMediaId: block.blocked.avatarMediaId, showLastSeen: false, lastSeenAt: null }),
    });
  }),
);

usersRouter.post(
  '/:id/block',
  asyncHandler(async (req, res) => {
    const userId = userIdOf(req);
    const targetId = req.params.id;
    if (targetId === userId) throw badRequest('VALIDATION_ERROR', 'You cannot block yourself');
    const target = await prisma.user.findUnique({ where: { id: targetId } });
    if (!target || target.deletedAt) throw notFound('User not found');
    await prisma.block.upsert({
      where: { blockerId_blockedId: { blockerId: userId, blockedId: targetId } },
      create: { blockerId: userId, blockedId: targetId },
      update: {},
    });
    const chatIds = await sharedPrivateChatIds(userId, targetId);
    for (const chatId of chatIds) await broadcastChat(chatId, 'chat:updated');
    res.json({ ok: true });
  }),
);

usersRouter.delete(
  '/:id/block',
  asyncHandler(async (req, res) => {
    const userId = userIdOf(req);
    await prisma.block.deleteMany({ where: { blockerId: userId, blockedId: req.params.id } });
    res.json({ ok: true });
  }),
);

async function sharedPrivateChatIds(userA: string, userB: string): Promise<string[]> {
  const chats = await prisma.chat.findMany({
    where: { type: 'PRIVATE', AND: [{ members: { some: { userId: userA } } }, { members: { some: { userId: userB } } }] },
    select: { id: true },
  });
  return chats.map((chat) => chat.id);
}

const reportSchema = z
  .object({
    reason: z.enum(['spam', 'abuse', 'scam', 'impersonation', 'inappropriate', 'other']),
    details: optionalTextField(500, 'Details'),
    chatId: z.string().uuid().optional(),
    messageId: z.string().uuid().optional(),
  })
  .strict();

usersRouter.post(
  '/:id/report',
  rateLimit({ name: 'report', windowSeconds: 3600, max: 20, key: (req) => req.userId ?? 'anon' }),
  asyncHandler(async (req, res) => {
    const userId = userIdOf(req);
    const targetId = req.params.id;
    const body = parseInput(reportSchema, req.body);
    if (targetId === userId) throw badRequest('VALIDATION_ERROR', 'You cannot report yourself');
    const target = await prisma.user.findUnique({ where: { id: targetId } });
    if (!target) throw notFound('User not found');
    await prisma.report.create({
      data: {
        reporterId: userId,
        reportedUserId: targetId,
        reason: body.reason,
        details: body.details ?? null,
        chatId: body.chatId ?? null,
        messageId: body.messageId ?? null,
      },
    });
    logger.info({ reporterId: userId, reportedUserId: targetId, reason: body.reason }, 'User report received');
    res.json({ ok: true });
  }),
);

usersRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const userId = userIdOf(req);
    const target = await prisma.user.findUnique({ where: { id: req.params.id }, include: userWithSettingsInclude });
    if (!target || target.deletedAt) throw notFound('User not found');
    const summary = await serializeUserSummary(userId, target);
    const [blockedByMe, contactIds] = await Promise.all([
      prisma.block.findUnique({ where: { blockerId_blockedId: { blockerId: userId, blockedId: target.id } } }),
      contactUserIds(userId),
    ]);
    res.json({ user: { ...summary, bio: target.bio, phone: contactIds.includes(target.id) ? target.phone : null, isBlocked: blockedByMe !== null, isContact: contactIds.includes(target.id) } });
  }),
);

