import { Router } from 'express';
import { LIMITS } from '@chat/shared';
import { z } from 'zod';
import { asyncHandler } from '../lib/http';
import { prisma } from '../lib/prisma';
import { requireAuth, userIdOf } from '../middleware/auth';
import { parseInput } from '../services/validation';

export const notificationsRouter = Router();
notificationsRouter.use(requireAuth);

const tokenSchema = z
  .object({
    token: z.string().min(10).max(LIMITS.FCM_TOKEN_MAX),
    platform: z.enum(['ios', 'android', 'web', 'unknown']),
  })
  .strict();

/** Register (or refresh) the FCM device token for push notifications. */
notificationsRouter.post(
  '/token',
  asyncHandler(async (req, res) => {
    const userId = userIdOf(req);
    const body = parseInput(tokenSchema, req.body);
    await prisma.deviceToken.upsert({
      where: { token: body.token },
      create: { userId, token: body.token, platform: body.platform },
      update: { userId, platform: body.platform },
    });
    res.json({ ok: true });
  }),
);

notificationsRouter.delete(
  '/token',
  asyncHandler(async (req, res) => {
    const userId = userIdOf(req);
    const body = parseInput(z.object({ token: z.string().min(10).max(LIMITS.FCM_TOKEN_MAX) }).strict(), req.body ?? {});
    await prisma.deviceToken.deleteMany({ where: { userId, token: body.token } });
    res.json({ ok: true });
  }),
);
