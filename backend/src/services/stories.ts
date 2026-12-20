import type { Media, Story, StoryPrivacy, StoryType, User } from '@prisma/client';
import {
  LIMITS,
  type MediaRef,
  type StoryDTO,
  type StoryGroupDTO,
  type StoryPrivacy as StoryPrivacyValue,
  type StoryType as StoryTypeValue,
  type StoryViewerDTO,
  type UserSummary,
} from '@chat/shared';
import { encryptJson, decryptJson } from '../lib/crypto';
import { badRequest, forbidden, notFound } from '../lib/errors';
import { logger } from '../lib/logger';
import { prisma } from '../lib/prisma';
import { getStorage } from '../lib/storage';
import { emitToUsers } from '../realtime/bus';
import { getOrCreatePrivateChat } from './access';
import { sendMessageAndBroadcast } from './messages';
import { notifyNewStory, logNotificationFailure } from './notifications';
import { toMediaRef } from './media';
import { contactUserIds, serializeUserSummaries } from './users';
import { cleanText, parseInput, stripControlChars, textField } from './validation';

const ALLOWED_FONTS = ['system', 'serif', 'mono', 'rounded', 'bold', 'light'] as const;
const COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

interface StoryContent {
  text?: string;
  caption?: string;
  backgroundColor?: string;
  fontFamily?: string;
}

type StoryWithRelations = Story & {
  user: User;
  media: Media | null;
  views: Array<{ viewerId: string }>;
};

const storyInclude = {
  user: true,
  media: true,
  views: { select: { viewerId: true } },
} as const;

function decryptStory(story: Pick<Story, 'ciphertext'>): StoryContent {
  try {
    const content = decryptJson<StoryContent>(story.ciphertext);
    return content && typeof content === 'object' ? content : {};
  } catch {
    return {};
  }
}

function serializeStory(viewerId: string, story: StoryWithRelations, summary: UserSummary): StoryDTO {
  const content = decryptStory(story);
  const isMine = story.userId === viewerId;
  const media: MediaRef | null = story.media ? toMediaRef(story.media) : null;
  return {
    id: story.id,
    userId: story.userId,
    user: summary,
    type: story.type as StoryTypeValue,
    text: content.text ?? null,
    media,
    backgroundColor: content.backgroundColor ?? null,
    fontFamily: content.fontFamily ?? null,
    caption: content.caption ?? null,
    privacy: story.privacy as StoryPrivacyValue,
    createdAt: story.createdAt.toISOString(),
    expiresAt: story.expiresAt.toISOString(),
    viewedByMe: isMine || story.views.some((view) => view.viewerId === viewerId),
    viewCount: isMine ? story.views.length : null,
    isMine,
  };
}

async function serializeStories(viewerId: string, stories: StoryWithRelations[]): Promise<StoryDTO[]> {
  const summaries = await serializeUserSummaries(
    viewerId,
    stories.map((story) => story.user),
  );
  return stories.map((story) => {
    const summary = summaries.get(story.userId) ?? {
      id: story.userId,
      name: story.user.name,
      avatarMediaId: story.user.avatarMediaId,
      showLastSeen: false,
      lastSeenAt: null,
    };
    return serializeStory(viewerId, story, summary);
  });
}

/** Users allowed to see a story. */
async function eligibleViewerIds(ownerId: string, privacy: StoryPrivacy, recipients: string[]): Promise<string[]> {
  if (privacy === 'ONLY_ME') return [];
  if (privacy === 'SELECTED') return recipients;
  const contacts = await contactUserIds(ownerId);
  return contacts.filter((id) => id !== ownerId);
}

async function canViewStory(viewerId: string, story: Pick<Story, 'id' | 'userId' | 'privacy' | 'expiresAt'>): Promise<boolean> {
  if (story.userId === viewerId) return true;
  if (story.expiresAt.getTime() <= Date.now()) return false;
  if (story.privacy === 'ONLY_ME') return false;
  if (story.privacy === 'SELECTED') {
    const recipient = await prisma.storyRecipient.findUnique({
      where: { storyId_userId: { storyId: story.id, userId: viewerId } },
      select: { id: true },
    });
    return recipient !== null;
  }
  const contact = await prisma.contact.findUnique({
    where: { ownerId_contactUserId: { ownerId: story.userId, contactUserId: viewerId } },
    select: { id: true },
  });
  return contact !== null;
}

export interface CreateStoryInput {
  type: StoryTypeValue;
  text?: string;
  caption?: string;
  mediaId?: string;
  backgroundColor?: string;
  fontFamily?: string;
  privacy: StoryPrivacyValue;
  selectedUserIds?: string[];
}

export async function createStory(userId: string, input: CreateStoryInput): Promise<StoryDTO> {
  const content: StoryContent = {};
  let mediaId: string | null = null;

  if (input.type === 'TEXT') {
    content.text = cleanText(input.text, 1, LIMITS.STORY_TEXT_MAX, 'Story text');
    if (input.backgroundColor !== undefined) {
      const color = stripControlChars(input.backgroundColor).trim();
      if (!COLOR_PATTERN.test(color)) throw badRequest('VALIDATION_ERROR', 'Background color must be a hex color like #1F2937');
      content.backgroundColor = color;
    }
    if (input.fontFamily !== undefined) {
      if (!(ALLOWED_FONTS as readonly string[]).includes(input.fontFamily)) throw badRequest('VALIDATION_ERROR', 'Unsupported font');
      content.fontFamily = input.fontFamily;
    }
  } else {
    if (!input.mediaId) throw badRequest('VALIDATION_ERROR', 'Choose a photo or video first');
    const media = await prisma.media.findUnique({ where: { id: input.mediaId } });
    if (!media || media.ownerId !== userId || media.purpose !== 'STORY') {
      throw badRequest('VALIDATION_ERROR', 'Story media not found. Upload it again.');
    }
    const expectedKind = input.type === 'IMAGE' ? 'IMAGE' : 'VIDEO';
    if (media.kind !== expectedKind) throw badRequest('VALIDATION_ERROR', 'The media does not match the story type');
    if (input.type === 'VIDEO' && media.durationMs !== null && media.durationMs > LIMITS.STORY_VIDEO_MAX_MS) {
      throw badRequest('VALIDATION_ERROR', 'Story videos can be at most 30 seconds long');
    }
    mediaId = media.id;
    if (input.caption !== undefined) {
      const caption = stripControlChars(input.caption).trim();
      if (caption.length > LIMITS.CAPTION_MAX) throw badRequest('VALIDATION_ERROR', 'Caption is too long');
      if (caption.length > 0) content.caption = caption;
    }
  }

  let selectedUserIds: string[] = [];
  if (input.privacy === 'SELECTED') {
    selectedUserIds = Array.from(new Set(input.selectedUserIds ?? [])).filter((id) => id !== userId);
    if (selectedUserIds.length === 0) throw badRequest('VALIDATION_ERROR', 'Choose at least one contact to share with');
    const existing = await prisma.user.count({ where: { id: { in: selectedUserIds }, deletedAt: null } });
    if (existing !== selectedUserIds.length) throw badRequest('VALIDATION_ERROR', 'One or more selected contacts do not exist');
  } else if (input.privacy !== 'ALL_CONTACTS' && input.privacy !== 'ONLY_ME') {
    throw badRequest('VALIDATION_ERROR', 'Invalid story privacy');
  }

  const now = new Date();
  const story = await prisma.story.create({
    data: {
      userId,
      type: input.type,
      ciphertext: encryptJson(content),
      mediaId,
      privacy: input.privacy as StoryPrivacy,
      expiresAt: new Date(now.getTime() + LIMITS.STORY_TTL_MS),
      recipients: { create: selectedUserIds.map((recipientId) => ({ userId: recipientId })) },
    },
    include: storyInclude,
  });

  const viewerIds = await eligibleViewerIds(userId, story.privacy, selectedUserIds);
  const [dto] = await serializeStories(userId, [story]);
  if (!dto) throw new Error('Story serialization failed');

  // Personalize the realtime event for every eligible viewer.
  const summaries = await serializeUserSummaries(null, [story.user]);
  const baseSummary = summaries.get(userId) ?? { id: userId, name: story.user.name, avatarMediaId: story.user.avatarMediaId, showLastSeen: false, lastSeenAt: null };
  for (const viewerId of viewerIds) {
    emitToUsers([viewerId], 'story:new', { ...dto, isMine: false, viewedByMe: false, viewCount: null, user: { ...baseSummary, showLastSeen: false, online: undefined, lastSeenAt: null } });
  }
  notifyNewStory({ story: dto, viewerIds }).catch(logNotificationFailure);
  return dto;
}

/** Active stories grouped by author: mine first, then unviewed, then most recent. */
export async function storyFeed(userId: string): Promise<StoryGroupDTO[]> {
  const now = new Date();
  const contacts = await contactUserIds(userId);
  const stories = await prisma.story.findMany({
    where: {
      expiresAt: { gt: now },
      user: { deletedAt: null },
      OR: [
        { userId },
        { privacy: 'ALL_CONTACTS', userId: { in: contacts } },
        { privacy: 'SELECTED', recipients: { some: { userId } } },
      ],
    },
    include: storyInclude,
    orderBy: { createdAt: 'asc' },
  });
  if (stories.length === 0) return [];

  const dtos = await serializeStories(userId, stories);
  const byUser = new Map<string, StoryDTO[]>();
  for (const dto of dtos) {
    const list = byUser.get(dto.userId) ?? [];
    list.push(dto);
    byUser.set(dto.userId, list);
  }

  const groups: StoryGroupDTO[] = Array.from(byUser.values()).map((list) => {
    const user = list[0]?.user ?? { id: list[0]?.userId ?? '', name: '', avatarMediaId: null, showLastSeen: false, lastSeenAt: null };
    return {
      user,
      isMine: list[0]?.isMine ?? false,
      allViewed: list.every((story) => story.viewedByMe),
      latestAt: list.map((story) => story.createdAt).sort().reverse()[0] ?? now.toISOString(),
      stories: list,
    };
  });

  return groups.sort((a, b) => {
    if (a.isMine !== b.isMine) return a.isMine ? -1 : 1;
    if (a.allViewed !== b.allViewed) return a.allViewed ? 1 : -1;
    return b.latestAt.localeCompare(a.latestAt);
  });
}

export async function viewStory(userId: string, storyId: string): Promise<{ viewCount: number }> {
  const story = await prisma.story.findUnique({ where: { id: storyId }, select: { id: true, userId: true, privacy: true, expiresAt: true } });
  if (!story) throw notFound('Story not found');
  if (story.expiresAt.getTime() <= Date.now()) throw notFound('This story has expired');
  if (!(await canViewStory(userId, story))) throw forbidden('You cannot view this story');

  const existing = await prisma.storyView.findUnique({ where: { storyId_viewerId: { storyId, viewerId: userId } } });
  if (!existing && story.userId !== userId) {
    await prisma.storyView.create({ data: { storyId, viewerId: userId } });
  }
  const viewCount = await prisma.storyView.count({ where: { storyId } });
  if (!existing && story.userId !== userId) {
    emitToUsers([story.userId], 'story:viewed', { storyId, viewerId: userId, viewedAt: new Date().toISOString(), viewCount });
  }
  return { viewCount };
}

export async function listStoryViewers(userId: string, storyId: string): Promise<StoryViewerDTO[]> {
  const story = await prisma.story.findUnique({ where: { id: storyId }, select: { id: true, userId: true } });
  if (!story) throw notFound('Story not found');
  if (story.userId !== userId) throw forbidden('Only the author can see story viewers');
  const views = await prisma.storyView.findMany({
    where: { storyId },
    orderBy: { viewedAt: 'desc' },
    include: { viewer: true },
  });
  const summaries = await serializeUserSummaries(userId, views.map((view) => view.viewer));
  return views.map((view) => ({
    user: summaries.get(view.viewerId) ?? { id: view.viewerId, name: view.viewer.name, avatarMediaId: view.viewer.avatarMediaId, showLastSeen: false, lastSeenAt: null },
    viewedAt: view.viewedAt.toISOString(),
  }));
}

export async function deleteStory(userId: string, storyId: string): Promise<void> {
  const story = await prisma.story.findUnique({ where: { id: storyId }, include: { recipients: { select: { userId: true } } } });
  if (!story) throw notFound('Story not found');
  if (story.userId !== userId) throw forbidden('You can only delete your own stories');
  const viewerIds = await eligibleViewerIds(userId, story.privacy, story.recipients.map((recipient) => recipient.userId));
  await prisma.story.delete({ where: { id: storyId } });
  emitToUsers(viewerIds, 'story:deleted', { storyId, userId });
  emitToUsers([userId], 'story:deleted', { storyId, userId });
}

export async function replyToStory(userId: string, storyId: string, rawText: string): Promise<void> {
  const story = await prisma.story.findUnique({ where: { id: storyId }, select: { id: true, userId: true, privacy: true, expiresAt: true } });
  if (!story) throw notFound('Story not found');
  if (story.expiresAt.getTime() <= Date.now()) throw notFound('This story has expired');
  if (story.userId === userId) throw badRequest('VALIDATION_ERROR', 'You cannot reply to your own story');
  if (!(await canViewStory(userId, story))) throw forbidden('You cannot view this story');
  const text = parseInput(textField(1, LIMITS.MESSAGE_TEXT_MAX, 'Reply'), rawText);
  const chat = await getOrCreatePrivateChat(userId, story.userId);
  await sendMessageAndBroadcast(userId, {
    chatId: chat.id,
    clientId: `story-${storyId.slice(0, 8)}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
    type: 'TEXT',
    payload: { text },
  });
}

/** Scheduled cleanup: delete expired stories and their orphaned media. */
export async function purgeExpiredStories(): Promise<number> {
  const expired = await prisma.story.findMany({
    where: { expiresAt: { lte: new Date() } },
    include: { media: true },
    take: 500,
  });
  if (expired.length === 0) return 0;
  const ids = expired.map((story) => story.id);
  await prisma.story.deleteMany({ where: { id: { in: ids } } });

  const storage = getStorage();
  for (const story of expired) {
    if (!story.media) continue;
    const stillUsed = await prisma.media.findUnique({
      where: { id: story.media.id },
      include: { stories: { select: { id: true } }, stickers: { select: { id: true } }, userAvatars: { select: { id: true } }, chatAvatars: { select: { id: true } } },
    });
    if (stillUsed && stillUsed.stories.length === 0 && stillUsed.stickers.length === 0 && stillUsed.userAvatars.length === 0 && stillUsed.chatAvatars.length === 0) {
      await prisma.media.delete({ where: { id: story.media.id } }).catch(() => undefined);
      await storage.delete(story.media.key).catch((error: unknown) => logger.warn({ err: String(error) }, 'Failed to delete story media object'));
    }
  }
  return expired.length;
}
