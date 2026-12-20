import { Router } from 'express';
import type { SearchResultsDTO } from '@chat/shared';
import { z } from 'zod';
import { asyncHandler, stringQuery } from '../lib/http';
import { rateLimit } from '../lib/rateLimit';
import { prisma } from '../lib/prisma';
import { requireAuth, userIdOf } from '../middleware/auth';
import { chatInclude, serializeChats } from '../services/chats';
import { serializeUserSummaries } from '../services/users';
import { parseInput } from '../services/validation';

export const searchRouter = Router();
searchRouter.use(requireAuth);

const querySchema = z.object({ q: z.string().max(100) });

/**
 * Global search: chats by name / member name, and people by name or phone.
 * Message text lives encrypted on the server and is searched on the device
 * inside the local cache (see /api/chats/:id/search for single-chat search).
 */
searchRouter.get(
  '/',
  rateLimit({ name: 'global-search', windowSeconds: 60, max: 120, key: (req) => req.userId ?? 'anon' }),
  asyncHandler(async (req, res) => {
    const userId = userIdOf(req);
    const { q: rawQuery } = parseInput(querySchema, { q: stringQuery(req.query.q) });
    const q = rawQuery.trim();
    if (q.length === 0) {
      const empty: SearchResultsDTO = { chats: [], users: [] };
      res.json(empty);
      return;
    }

    const digitsOnly = q.replace(/[^\d+]/g, '');
    const [chats, users] = await Promise.all([
      prisma.chat.findMany({
        where: {
          members: { some: { userId, leftAt: null } },
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            {
              type: 'PRIVATE',
              members: { some: { leftAt: null, userId: { not: userId }, user: { name: { contains: q, mode: 'insensitive' }, deletedAt: null } } },
            },
          ],
        },
        include: chatInclude,
        orderBy: { updatedAt: 'desc' },
        take: 20,
      }),
      prisma.user.findMany({
        where: {
          deletedAt: null,
          id: { not: userId },
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            ...(digitsOnly.length >= 5 ? [{ phone: { contains: digitsOnly.startsWith('+') ? digitsOnly : `+${digitsOnly}` } }] : []),
          ],
        },
        take: 20,
        orderBy: { name: 'asc' },
      }),
    ]);

    const chatDtos = await serializeChats(userId, chats);
    const summaries = await serializeUserSummaries(userId, users);
    const result: SearchResultsDTO = {
      chats: chatDtos,
      users: users.map((user) => summaries.get(user.id)).filter((summary): summary is NonNullable<typeof summary> => Boolean(summary)),
    };
    res.json(result);
  }),
);
