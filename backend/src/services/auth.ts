import type { User } from '@prisma/client';
import {
  LIMITS,
  type AuthResponse,
  type AuthTokens,
  type OtpRequestResponse,
} from '@chat/shared';
import { env } from '../config/env';
import { generateOtp, randomToken, safeEqualHex, sha256Hex } from '../lib/crypto';
import { AppError, badRequest, tooManyRequests, unauthorized } from '../lib/errors';
import { signAccessToken } from '../lib/jwt';
import { logger } from '../lib/logger';
import { prisma } from '../lib/prisma';
import { createSmsProvider, maskPhone } from '../lib/sms';
import { getStore } from '../lib/store';
import { leaveAllChats } from './chats';
import { serializeUser, userWithSettingsInclude, type UserWithSettings } from './users';
import { cleanText, normalizePhone, parseInput, phoneSchema } from './validation';
import { emitToUsers } from '../realtime/bus';

const OTP_CODE_PATTERN = /^\d{6}$/;

function hashOtp(phone: string, code: string): string {
  return sha256Hex(`${phone}:${code}:${env.JWT_REFRESH_SECRET}`);
}

function hashRefreshToken(token: string): string {
  return sha256Hex(`${token}:${env.JWT_REFRESH_SECRET}`);
}

const disabledKey = (userId: string): string => `user:disabled:${userId}`;

/** Request an OTP for a phone number. Creates no user yet. */
export async function requestOtp(rawPhone: unknown): Promise<OtpRequestResponse> {
  const phone = parseInput(phoneSchema, rawPhone, 'Invalid phone number');
  const store = getStore();

  // Per-phone hourly quota (protects the SMS provider from abuse).
  const quotaKey = `otp:quota:${phone}`;
  const quota = await store.incr(quotaKey);
  if (quota === 1) await store.expire(quotaKey, 3600);
  if (quota > LIMITS.OTP_MAX_REQUESTS_PER_HOUR) {
    throw tooManyRequests('Too many codes requested for this number. Try again in an hour.');
  }

  const latest = await prisma.otpCode.findFirst({ where: { phone }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } });
  if (latest) {
    const elapsedSeconds = Math.floor((Date.now() - latest.createdAt.getTime()) / 1000);
    if (elapsedSeconds < LIMITS.OTP_RESEND_SECONDS) {
      const wait = LIMITS.OTP_RESEND_SECONDS - elapsedSeconds;
      throw new AppError(429, 'OTP_RESEND_TOO_SOON', `Please wait ${wait} second(s) before requesting a new code.`);
    }
  }

  const code = generateOtp(LIMITS.OTP_LENGTH);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + LIMITS.OTP_TTL_SECONDS * 1000);

  // Only the newest code stays valid.
  await prisma.otpCode.updateMany({ where: { phone, consumedAt: null }, data: { consumedAt: now } });
  const record = await prisma.otpCode.create({ data: { phone, codeHash: hashOtp(phone, code), expiresAt } });

  try {
    await createSmsProvider().sendOtp(phone, code);
  } catch (error) {
    await prisma.otpCode.delete({ where: { id: record.id } }).catch(() => undefined);
    throw error;
  }

  logger.info({ phone: maskPhone(phone) }, 'OTP sent');
  return {
    expiresInSeconds: LIMITS.OTP_TTL_SECONDS,
    resendAfterSeconds: LIMITS.OTP_RESEND_SECONDS,
    ...(env.OTP_DEV_MODE ? { devCode: code } : {}),
  };
}

async function issueTokens(userId: string, deviceInfo?: string): Promise<AuthTokens> {
  const access = signAccessToken(userId);
  const refreshToken = randomToken(48);
  const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);
  await prisma.refreshToken.create({
    data: {
      userId,
      tokenHash: hashRefreshToken(refreshToken),
      expiresAt,
      deviceInfo: deviceInfo ? deviceInfo.slice(0, 200) : null,
    },
  });
  return { accessToken: access.token, refreshToken, accessTokenExpiresAt: access.expiresAt.toISOString() };
}

async function buildAuthResponse(user: UserWithSettings, isNewUser: boolean, deviceInfo?: string): Promise<AuthResponse> {
  const tokens = await issueTokens(user.id, deviceInfo);
  return { ...tokens, user: serializeUser(user), isNewUser };
}

/** Verify an OTP, create the account on first login and issue tokens. */
export async function verifyOtp(input: {
  phone: unknown;
  code: unknown;
  deviceInfo?: string;
  platform?: string;
  fcmToken?: string;
}): Promise<AuthResponse> {
  const phone = parseInput(phoneSchema, input.phone, 'Invalid phone number');
  const code = typeof input.code === 'string' ? input.code.trim() : '';
  if (!OTP_CODE_PATTERN.test(code)) throw badRequest('OTP_INVALID', 'Enter the 6 digit code');

  const otp = await prisma.otpCode.findFirst({ where: { phone, consumedAt: null }, orderBy: { createdAt: 'desc' } });
  if (!otp) throw badRequest('OTP_EXPIRED', 'This code is no longer valid. Request a new code.');
  if (otp.expiresAt.getTime() <= Date.now()) {
    await prisma.otpCode.update({ where: { id: otp.id }, data: { consumedAt: new Date() } });
    throw badRequest('OTP_EXPIRED', 'This code has expired. Request a new code.');
  }
  if (otp.attempts >= LIMITS.OTP_MAX_ATTEMPTS) {
    await prisma.otpCode.update({ where: { id: otp.id }, data: { consumedAt: new Date() } });
    throw badRequest('OTP_TOO_MANY_ATTEMPTS', 'Too many incorrect attempts. Request a new code.');
  }

  if (!safeEqualHex(hashOtp(phone, code), otp.codeHash)) {
    const attempts = otp.attempts + 1;
    const exhausted = attempts >= LIMITS.OTP_MAX_ATTEMPTS;
    await prisma.otpCode.update({
      where: { id: otp.id },
      data: { attempts, ...(exhausted ? { consumedAt: new Date() } : {}) },
    });
    if (exhausted) throw badRequest('OTP_TOO_MANY_ATTEMPTS', 'Too many incorrect attempts. Request a new code.');
    const left = LIMITS.OTP_MAX_ATTEMPTS - attempts;
    throw badRequest('OTP_INVALID', `Incorrect code. ${left} attempt(s) left.`);
  }

  await prisma.otpCode.update({ where: { id: otp.id }, data: { consumedAt: new Date() } });

  let user = await prisma.user.findUnique({ where: { phone }, include: userWithSettingsInclude });
  let isNewUser = false;
  if (!user || user.deletedAt) {
    user = await prisma.user.create({
      data: { phone, settings: { create: {} } },
      include: userWithSettingsInclude,
    });
    isNewUser = true;
  } else if (!user.settings) {
    await prisma.userSettings.create({ data: { userId: user.id } });
    user = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, include: userWithSettingsInclude });
  }

  if (input.fcmToken) {
    await prisma.deviceToken.upsert({
      where: { token: input.fcmToken },
      create: { userId: user.id, token: input.fcmToken, platform: input.platform ?? 'unknown' },
      update: { userId: user.id, platform: input.platform ?? 'unknown' },
    }).catch(() => undefined);
  }

  logger.info({ userId: user.id }, 'OTP verified');
  return buildAuthResponse(user, isNewUser || user.name.length === 0, input.deviceInfo);
}

/** Rotate a refresh token. Reuse of a revoked token revokes every session. */
export async function refreshTokens(input: { refreshToken: unknown; deviceInfo?: string }): Promise<AuthResponse> {
  if (typeof input.refreshToken !== 'string' || input.refreshToken.length < 20) throw unauthorized('Invalid refresh token');
  const tokenHash = hashRefreshToken(input.refreshToken);
  const stored = await prisma.refreshToken.findUnique({ where: { tokenHash }, include: { user: { include: userWithSettingsInclude } } });
  if (!stored) throw unauthorized('Invalid refresh token');

  if (stored.revokedAt) {
    // The token was already rotated or logged out. Treat as theft and revoke the family.
    await prisma.refreshToken.updateMany({ where: { userId: stored.userId, revokedAt: null }, data: { revokedAt: new Date() } });
    logger.warn({ userId: stored.userId }, 'Refresh token reuse detected');
    throw unauthorized('Session expired. Please sign in again.');
  }
  if (stored.expiresAt.getTime() <= Date.now() || stored.user.deletedAt) throw unauthorized('Session expired. Please sign in again.');
  if (await getStore().get(disabledKey(stored.userId))) throw unauthorized('Account is no longer active');

  const newToken = randomToken(48);
  const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);
  const created = await prisma.$transaction(async (tx) => {
    const next = await tx.refreshToken.create({
      data: {
        userId: stored.userId,
        tokenHash: hashRefreshToken(newToken),
        expiresAt,
        deviceInfo: input.deviceInfo ? input.deviceInfo.slice(0, 200) : stored.deviceInfo,
      },
    });
    await tx.refreshToken.update({ where: { id: stored.id }, data: { revokedAt: new Date(), replacedById: next.id } });
    return next;
  });
  if (!created) throw unauthorized('Could not refresh session');

  const access = signAccessToken(stored.userId);
  return {
    accessToken: access.token,
    refreshToken: newToken,
    accessTokenExpiresAt: access.expiresAt.toISOString(),
    user: serializeUser(stored.user),
    isNewUser: false,
  };
}

export async function logout(userId: string, input: { refreshToken?: string; allDevices?: boolean; fcmToken?: string }): Promise<void> {
  if (input.allDevices) {
    await prisma.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
    await prisma.deviceToken.deleteMany({ where: { userId } });
  } else if (input.refreshToken) {
    await prisma.refreshToken.updateMany({ where: { userId, tokenHash: hashRefreshToken(input.refreshToken), revokedAt: null }, data: { revokedAt: new Date() } });
  }
  if (input.fcmToken) {
    await prisma.deviceToken.deleteMany({ where: { userId, token: input.fcmToken } });
  }
}

/** Soft-delete the account: anonymize the profile, revoke sessions, keep chat history. */
export async function deleteAccount(userId: string): Promise<void> {
  const now = new Date();
  const memberships = await prisma.chatMember.findMany({ where: { userId, leftAt: null }, select: { chatId: true } });
  const partnerIds = new Set<string>();

  await prisma.$transaction([
    prisma.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: now } }),
    prisma.deviceToken.deleteMany({ where: { userId } }),
    prisma.story.deleteMany({ where: { userId } }),
    prisma.contact.deleteMany({ where: { OR: [{ ownerId: userId }, { contactUserId: userId }] } }),
    prisma.block.deleteMany({ where: { OR: [{ blockerId: userId }, { blockedId: userId }] } }),
    prisma.note.updateMany({ where: { userId, deletedAt: null }, data: { deletedAt: now, isPinned: false } }),
    prisma.stickerPack.deleteMany({ where: { creatorId: userId, isSystem: false } }),
    prisma.user.update({
      where: { id: userId },
      data: { phone: `deleted:${userId}`, name: '', bio: '', avatarMediaId: null, lastSeenPrivacy: 'NOBODY', lastSeenAt: null, deletedAt: now },
    }),
  ]);

  await getStore().set(disabledKey(userId), '1');
  await prisma.userSettings.updateMany({ where: { userId }, data: { pushEnabled: false, language: 'ar', theme: 'system' } });

  if (memberships.length > 0) {
    const memberRows = await prisma.chatMember.findMany({
      where: { chatId: { in: memberships.map((membership) => membership.chatId) }, leftAt: null, userId: { not: userId } },
      select: { chatId: true, userId: true },
    });
    for (const row of memberRows) partnerIds.add(row.userId);
    await leaveAllChats(userId);
    const deleted = await prisma.user.findUnique({ where: { id: userId }, include: userWithSettingsInclude });
    if (deleted) emitToUsers(Array.from(partnerIds), 'user:updated', serializeUser(deleted));
  }
}

export async function isUserDisabled(userId: string): Promise<boolean> {
  return (await getStore().get(disabledKey(userId))) !== null;
}

export function normalizeAuthPhone(value: unknown): string {
  return parseInput(phoneSchema, value, 'Invalid phone number');
}

export function normalizeName(value: unknown): string {
  return cleanText(value, 1, LIMITS.NAME_MAX, 'Name');
}

export type { User };
