import { logger } from './lib/logger';
import { prisma } from './lib/prisma';
import { expireStaleCalls } from './services/calls';
import { purgeExpiredStories } from './services/stories';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

async function safeRun(name: string, job: () => Promise<unknown>): Promise<void> {
  try {
    await job();
  } catch (error) {
    logger.error({ job: name, err: error instanceof Error ? error.message : String(error) }, 'Background job failed');
  }
}

/** Remove OTP codes older than one day and refresh tokens that can no longer be used. */
export async function purgeStaleAuthRecords(): Promise<void> {
  const dayAgo = new Date(Date.now() - 24 * HOUR);
  const refreshCutoff = new Date(Date.now() - 30 * 24 * HOUR);
  await prisma.otpCode.deleteMany({ where: { createdAt: { lt: dayAgo } } });
  await prisma.refreshToken.deleteMany({
    where: {
      OR: [{ expiresAt: { lt: new Date() } }, { revokedAt: { lt: refreshCutoff } }],
    },
  });
}

/**
 * Start periodic jobs:
 *  - expired stories are purged continuously (24 hour lifetime),
 *  - calls that ring too long become MISSED,
 *  - stale auth records are removed.
 */
export function startJobs(): NodeJS.Timeout[] {
  const timers: NodeJS.Timeout[] = [];

  const storyTimer = setInterval(() => void safeRun('purgeExpiredStories', purgeExpiredStories), 5 * MINUTE);
  const callTimer = setInterval(() => void safeRun('expireStaleCalls', expireStaleCalls), 10 * 1000);
  const authTimer = setInterval(() => void safeRun('purgeStaleAuthRecords', purgeStaleAuthRecords), 6 * HOUR);
  timers.push(storyTimer, callTimer, authTimer);

  for (const timer of timers) timer.unref();
  void safeRun('purgeExpiredStories', purgeExpiredStories);
  void safeRun('expireStaleCalls', expireStaleCalls);
  return timers;
}

export function stopJobs(timers: NodeJS.Timeout[]): void {
  for (const timer of timers) clearInterval(timer);
}
