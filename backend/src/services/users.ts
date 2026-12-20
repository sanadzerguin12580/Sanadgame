import type { Prisma, User, UserSettings } from '@prisma/client';
import {
  LANGUAGES,
  LAST_SEEN_PRIVACIES,
  THEME_PREFERENCES,
  type ContactDTO,
  type LanguageCode,
  type ThemePreference,
  type UserDTO,
  type UserSettingsDTO,
  type UserSummary,
} from '@chat/shared';
import { prisma } from '../lib/prisma';
import { isOnline } from '../lib/presence';

export type UserWithSettings = User & { settings: UserSettings | null };

export const userWithSettingsInclude = { settings: true } satisfies Prisma.UserInclude;

export function isDeletedUser(user: Pick<User, 'deletedAt'>): boolean {
  return user.deletedAt !== null;
}

export function serializeSettings(settings: UserSettings | null): UserSettingsDTO {
  const language = LANGUAGES.includes(settings?.language as LanguageCode) ? (settings?.language as LanguageCode) : 'ar';
  const theme = THEME_PREFERENCES.includes(settings?.theme as ThemePreference) ? (settings?.theme as ThemePreference) : 'system';
  return {
    pushEnabled: settings?.pushEnabled ?? true,
    showPreview: settings?.showPreview ?? true,
    storyNotifications: settings?.storyNotifications ?? true,
    groupNotifications: settings?.groupNotifications ?? true,
    readReceiptsEnabled: settings?.readReceiptsEnabled ?? true,
    language,
    theme,
  };
}

export function serializeUser(user: UserWithSettings): UserDTO {
  const deleted = isDeletedUser(user);
  const lastSeenPrivacy = LAST_SEEN_PRIVACIES.includes(user.lastSeenPrivacy) ? user.lastSeenPrivacy : 'CONTACTS';
  return {
    id: user.id,
    phone: deleted ? '' : user.phone,
    name: deleted ? '' : user.name,
    bio: deleted ? '' : user.bio,
    avatarMediaId: deleted ? null : user.avatarMediaId,
    lastSeenPrivacy,
    lastSeenAt: deleted ? null : user.lastSeenAt ? user.lastSeenAt.toISOString() : null,
    createdAt: user.createdAt.toISOString(),
    settings: serializeSettings(user.settings),
  };
}

/**
 * Decide which of the target users allow `viewerId` to see their online
 * status and last seen time.
 */
export async function lastSeenVisibility(
  viewerId: string | null,
  targets: Array<Pick<User, 'id' | 'lastSeenPrivacy' | 'deletedAt'>>,
): Promise<Map<string, boolean>> {
  const result = new Map<string, boolean>();
  if (targets.length === 0) return result;

  const contactIds = new Set<string>();
  if (viewerId) {
    const rows = await prisma.contact.findMany({
      where: { ownerId: viewerId, contactUserId: { in: targets.map((target) => target.id) } },
      select: { contactUserId: true },
    });
    for (const row of rows) contactIds.add(row.contactUserId);
  }

  for (const target of targets) {
    if (target.deletedAt) {
      result.set(target.id, false);
    } else if (viewerId && target.id === viewerId) {
      result.set(target.id, true);
    } else if (target.lastSeenPrivacy === 'EVERYBODY') {
      result.set(target.id, true);
    } else if (target.lastSeenPrivacy === 'CONTACTS') {
      result.set(target.id, contactIds.has(target.id));
    } else {
      result.set(target.id, false);
    }
  }
  return result;
}

/** Serialize a list of users into summaries for a given viewer (presence-aware). */
export async function serializeUserSummaries(
  viewerId: string | null,
  users: Array<Pick<User, 'id' | 'name' | 'avatarMediaId' | 'lastSeenAt' | 'lastSeenPrivacy' | 'deletedAt'>>,
): Promise<Map<string, UserSummary>> {
  const unique = new Map<string, Pick<User, 'id' | 'name' | 'avatarMediaId' | 'lastSeenAt' | 'lastSeenPrivacy' | 'deletedAt'>>();
  for (const user of users) unique.set(user.id, user);
  const list = Array.from(unique.values());
  const [visibility, onlineFlags] = await Promise.all([
    lastSeenVisibility(viewerId, list),
    (async () => {
      const flags = await Promise.all(list.map(async (user) => ({ id: user.id, online: await isOnline(user.id) })));
      return new Set(flags.filter((flag) => flag.online).map((flag) => flag.id));
    })(),
  ]);

  const summaries = new Map<string, UserSummary>();
  for (const user of list) {
    const visible = visibility.get(user.id) ?? false;
    const deleted = user.deletedAt !== null;
    summaries.set(user.id, {
      id: user.id,
      name: deleted ? '' : user.name,
      avatarMediaId: deleted ? null : user.avatarMediaId,
      showLastSeen: visible,
      online: visible ? onlineFlags.has(user.id) : undefined,
      lastSeenAt: visible && user.lastSeenAt ? user.lastSeenAt.toISOString() : null,
    });
  }
  return summaries;
}

export async function serializeUserSummary(
  viewerId: string | null,
  user: Pick<User, 'id' | 'name' | 'avatarMediaId' | 'lastSeenAt' | 'lastSeenPrivacy' | 'deletedAt'>,
): Promise<UserSummary> {
  const map = await serializeUserSummaries(viewerId, [user]);
  const summary = map.get(user.id);
  if (!summary) {
    return { id: user.id, name: user.name, avatarMediaId: user.avatarMediaId, showLastSeen: false, lastSeenAt: null };
  }
  return summary;
}

/** True when either user has blocked the other. */
export async function isBlockedBetween(userA: string, userB: string): Promise<boolean> {
  const row = await prisma.block.findFirst({
    where: {
      OR: [
        { blockerId: userA, blockedId: userB },
        { blockerId: userB, blockedId: userA },
      ],
    },
    select: { id: true },
  });
  return row !== null;
}

export async function contactUserIds(ownerId: string): Promise<string[]> {
  const rows = await prisma.contact.findMany({ where: { ownerId }, select: { contactUserId: true } });
  return rows.map((row) => row.contactUserId);
}

export function serializeContact(
  user: Pick<User, 'id' | 'name' | 'avatarMediaId' | 'lastSeenAt' | 'lastSeenPrivacy' | 'deletedAt'>,
  phoneName?: string | null,
  summary?: UserSummary,
): ContactDTO {
  return {
    user: summary ?? {
      id: user.id,
      name: user.name,
      avatarMediaId: user.avatarMediaId,
      showLastSeen: false,
      lastSeenAt: null,
    },
    phoneName: phoneName ?? undefined,
    isRegistered: true,
  };
}
