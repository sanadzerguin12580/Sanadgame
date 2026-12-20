import { Router } from 'express';
import { LIMITS } from '@chat/shared';
import { z } from 'zod';
import { asyncHandler } from '../lib/http';
import { rateLimit } from '../lib/rateLimit';
import { requireAuth, userIdOf } from '../middleware/auth';
import { deleteAccount, logout, refreshTokens, requestOtp, verifyOtp } from '../services/auth';
import { parseInput } from '../services/validation';

export const authRouter = Router();

const requestOtpSchema = z.object({ phone: z.string().min(6).max(24) }).strict();
const verifyOtpSchema = z
  .object({
    phone: z.string().min(6).max(24),
    code: z.string().min(4).max(10),
    deviceInfo: z.string().max(200).optional(),
    platform: z.enum(['ios', 'android', 'web', 'unknown']).optional(),
    fcmToken: z.string().min(10).max(LIMITS.FCM_TOKEN_MAX).optional(),
  })
  .strict();
const refreshSchema = z.object({ refreshToken: z.string().min(20).max(300), deviceInfo: z.string().max(200).optional() }).strict();
const logoutSchema = z.object({ refreshToken: z.string().min(20).max(300).optional(), allDevices: z.boolean().optional(), fcmToken: z.string().max(LIMITS.FCM_TOKEN_MAX).optional() }).strict();

authRouter.post(
  '/otp/request',
  rateLimit({ name: 'otp-request-ip', windowSeconds: 600, max: 20 }),
  asyncHandler(async (req, res) => {
    const body = parseInput(requestOtpSchema, req.body);
    const result = await requestOtp(body.phone);
    res.json(result);
  }),
);

authRouter.post(
  '/otp/verify',
  rateLimit({ name: 'otp-verify-ip', windowSeconds: 600, max: 40 }),
  asyncHandler(async (req, res) => {
    const body = parseInput(verifyOtpSchema, req.body);
    const result = await verifyOtp(body);
    res.json(result);
  }),
);

authRouter.post(
  '/refresh',
  rateLimit({ name: 'token-refresh', windowSeconds: 60, max: 60 }),
  asyncHandler(async (req, res) => {
    const body = parseInput(refreshSchema, req.body);
    const result = await refreshTokens(body);
    res.json(result);
  }),
);

authRouter.post(
  '/logout',
  requireAuth,
  asyncHandler(async (req, res) => {
    const body = parseInput(logoutSchema, req.body ?? {});
    await logout(userIdOf(req), body);
    res.json({ ok: true });
  }),
);

authRouter.delete(
  '/account',
  requireAuth,
  asyncHandler(async (req, res) => {
    await deleteAccount(userIdOf(req));
    res.json({ ok: true });
  }),
);
