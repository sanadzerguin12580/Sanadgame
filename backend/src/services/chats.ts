import type { ChatMember, Prisma } from '@prisma/client';
import type { ChatDTO, ChatMemberDTO, ChatType, NotificationLevel, UserSummary } from '@chat/shared';
import { LIMITS } from '@chat/shared';
import { AppError, badRequest, conflict, forbidden, notFound } from '../lib/errors';
import { prisma } from '../lib/prisma';
import { emitToChat, emitToUsers, joinUsersToChat, removeUsersFromChat } from '../realtime/bus';
import { deactivateMember, ensureGroupHasAdmin, getActiveMemberIds, getOrCreatePrivateChat, requireActiveMembership, requireGroupAdmin } from './access';
import { messageInclude, serializeMessages } from './messageDto';
import { isBlockedBetween, serializeUserSummaries } from './users';
import { parseInput, textField } from './validation';

export const chatInclude = {
  members: { include: { user: true } },
} satisfies Prisma.ChatInclude;

export type ChatWithMembers = Prisma.ChatGetPayload<{ include: typeof chatInclude }>;

/* ------------------------------------------------------------------ */
/* Serialization                                                       */
/* ------------------------------------------------------------------ */

/**
 * Build the chat DTO for one viewer: last visible message, unread count,
 * per-member settings and presence-aware member summaries.
 */
export async function serializeChats(viewerId: string, chats: ChatWithMembers[]): Promise<ChatDTO[]> {
  if (chats.length === 0) return [];
  const chatIds = chats.map((chat) => chat.id);

  const [lastMessages, starredRows] = await Promise.all([
    prisma.message.findMany({
      where: { chatId: { in: chatIds }, deletedBy: { none: { userId: viewerId } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      distinct: ['chatId'],
      include: messageInclude,
    }),
    prisma.starredMessage.findMany({
      where: { userId: viewerId, message: { chatId: { in: chatIds } } },
      select: { messageId: true },
    }),
  ]);

  const summaryMap = await serializeUserSummaries(
    viewerId,
    chats.flatMap((chat) => chat.members.map((member) => member.user)),
  );
  const fallbackSummary = (userId: string, name: string): UserSummary => ({ id: userId, name, avatarMediaId: null, showLastSeen: false, lastSeenAt: null });

  const lastMessageByChat = new Map<string, ChatDTO['lastMessage']>();
  for (let index = 0; index < lastMessages.length; index += 1) {
    const row = lastMessages[index];
    if (!row) continue;
    const [dto] = await serializeMessages(viewerId, [row], new Set(starredRows.map((item) => item.messageId)));
    if (dto) lastMessageByChat.set(row.chatId, dto);
  }

  const unreadCounts = await Promise.all(
    chats.map((chat) => {
      const membership = chat.members.find((member) => member.userId === viewerId);
      return prisma.message.count({
        where: {
          chatId: chat.id,
          senderId: { not: viewerId },
          deletedAt: null,
          deletedBy: { none: { userId: viewerId } },
          ...(membership?.lastReadAt ? { createdAt: { gt: membership.lastReadAt } } : {}),
        },
      });
    }),
  );

  return chats.map((chat, index) => {
    const membership = chat.members.find((member) => member.userId === viewerId);
    const activeMembers = chat.members.filter((member) => member.leftAt === null);
    const members: ChatMemberDTO[] = activeMembers.map((member) => ({
      userId: member.userId,
      role: member.role,
      user: summaryMap.get(member.userId) ?? fallbackSummary(member.userId, member.user.name),
      joinedAt: member.joinedAt.toISOString(),
      lastReadAt: member.lastReadAt ? member.lastReadAt.toISOString() : null,
      notificationLevel: member.notificationLevel as NotificationLevel,
    }));
    const mutedActive = Boolean(membership?.isMuted) && (membership?.mutedUntil === null || (membership?.mutedUntil ? membership.mutedUntil > new Date() : true));
    return {
      id: chat.id,
      type: chat.type as ChatType,
      name: chat.name,
      avatarMediaId: chat.avatarMediaId,
      createdById: chat.createdById,
      createdAt: chat.createdAt.toISOString(),
      updatedAt: chat.updatedAt.toISOString(),
      members,
      lastMessage: lastMessageByChat.get(chat.id) ?? null,
      unreadCount: unreadCounts[index] ?? 0,
      isPinned: membership?.isPinned ?? false,
      isArchived: membership?.isArchived ?? false,
      isMuted: mutedActive,
      mutedUntil: membership?.mutedUntil ? membership.mutedUntil.toISOString() : null,
      notificationLevel: (membership?.notificationLevel ?? 'ALL') as NotificationLevel,
    };
  });
}

export async function loadChatForViewer(viewerId: string, chatId: string): Promise<ChatDTO> {
  await requireActiveMembership(chatId, viewerId);
  const chat = await prisma.chat.findUnique({ where: { id: chatId }, include: chatInclude });
  if (!chat) throw notFound('Chat not found');
  const [dto] = await serializeChats(viewerId, [chat]);
  if (!dto) throw notFound('Chat not found');
  return dto;
}

/** Realtime fan-out of a chat DTO, personalized for every active member. */
export async function broadcastChat(chatId: string, event: 'chat:new' | 'chat:updated', options: { onlyForUserId?: string } = {}): Promise<void> {
  const chat = await prisma.chat.findUnique({ where: { id: chatId }, include: chatInclude });
  if (!chat) return;
  const memberIds = options.onlyForUserId ? [options.onlyForUserId] : chat.members.filter((member) => member.leftAt === null).map((member) => member.userId);
  for (const memberId of memberIds) {
    const [dto] = await serializeChats(memberId, [chat]);
    if (!dto) continue;
    if (event === 'chat:new') emitToUsers([memberId], 'chat:new', dto);
    else emitToUsers([memberId], 'chat:updated', dto);
  }
}

/* ------------------------------------------------------------------ */
/* Listing / creation                                                  */
/* ------------------------------------------------------------------ */

export async function listChats(userId: string, filter: 'all' | 'archived'): Promise<ChatDTO[]> {
  const chats = await prisma.chat.findMany({
    where: {
      members: {
        some: {
          userId,
          leftAt: null,
          ...(filter === 'archived' ? { isArchived: true } : { isArchived: false }),
        },
      },
    },
    include: chatInclude,
    orderBy: { updatedAt: 'desc' },
    take: 200,
  });
  const dtos = await serializeChats(userId, chats);
  return dtos.sort((a, b) => {
    if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
    return b.updatedAt.localeCompare(a.updatedAt);
  });
}

export async function createPrivateChat(userId: string, otherUserId: string): Promise<ChatDTO> {
  if (userId === otherUserId) throw badRequest('VALIDATION_ERROR', 'You cannot start a chat with yourself');
  const other = await prisma.user.findUnique({ where: { id: otherUserId } });
  if (!other || other.deletedAt) throw notFound('User not found');
  if (await isBlockedBetween(userId, otherUserId)) throw new AppError(403, 'BLOCKED', 'You cannot message this user');

  const chat = await getOrCreatePrivateChat(userId, otherUserId);
  joinUsersToChat([userId, otherUserId], chat.id);
  await broadcastChat(chat.id, 'chat:new');
  return loadChatForViewer(userId, chat.id);
}

export interface CreateGroupInput {
  name: string;
  memberIds: string[];
  avatarMediaId?: string | null;
}

export async function createGroup(userId: string, input: CreateGroupInput): Promise<ChatDTO> {
  const name = parseInput(textField(1, LIMITS.GROUP_NAME_MAX, 'Group name'), input.name);
  const memberIds = Array.from(new Set(input.memberIds)).filter((id) => id !== userId);
  if (memberIds.length === 0) throw badRequest('VALIDATION_ERROR', 'Add at least one member');
  if (memberIds.length > 250) throw badRequest('VALIDATION_ERROR', 'A group can have at most 250 members');

  const users = await prisma.user.findMany({ where: { id: { in: memberIds }, deletedAt: null }, select: { id: true } });
  if (users.length !== memberIds.length) throw badRequest('VALIDATION_ERROR', 'One or more members do not exist');

  if (input.avatarMediaId) await validateAvatarMedia(userId, input.avatarMediaId);

  const chat = await prisma.chat.create({
    data: {
      type: 'GROUP',
      name,
      avatarMediaId: input.avatarMediaId ?? null,
      createdById: userId,
      members: {
        create: [
          { userId, role: 'ADMIN' },
          ...memberIds.map((memberId) => ({ userId: memberId, role: 'MEMBER' as const })),
        ],
      },
    },
  });
  joinUsersToChat([userId, ...memberIds], chat.id);
  await broadcastChat(chat.id, 'chat:new');
  return loadChatForViewer(userId, chat.id);
}

async function validateAvatarMedia(userId: string, mediaId: string): Promise<void> {
  const media = await prisma.media.findUnique({ where: { id: mediaId } });
  if (!media || media.ownerId !== userId || (media.kind !== 'AVATAR' && media.kind !== 'IMAGE')) {
    throw badRequest('VALIDATION_ERROR', 'Group photo not found. Upload it again.');
  }
}

/* ------------------------------------------------------------------ */
/* Group management                                                    */
/* ------------------------------------------------------------------ */

export async function updateGroup(userId: string, chatId: string, input: { name?: string; avatarMediaId?: string | null }): Promise<ChatDTO> {
  const { chat } = await requireGroupAdmin(chatId, userId);
  const data: Prisma.ChatUpdateInput = {};
  if (input.name !== undefined) {
    data.name = parseInput(textField(1, LIMITS.GROUP_NAME_MAX, 'Group name'), input.name);
  }
  if (input.avatarMediaId !== undefined) {
    if (input.avatarMediaId === null) {
      data.avatarMedia = { disconnect: true };
    } else {
      await validateAvatarMedia(userId, input.avatarMediaId);
      data.avatarMedia = { connect: { id: input.avatarMediaId } };
    }
  }
  if (Object.keys(data).length === 0) throw badRequest('VALIDATION_ERROR', 'Nothing to update');
  await prisma.chat.update({ where: { id: chat.id }, data });
  await broadcastChat(chatId, 'chat:updated');
  return loadChatForViewer(userId, chatId);
}

export async function addGroupMembers(userId: string, chatId: string, rawMemberIds: string[]): Promise<ChatDTO> {
  await requireGroupAdmin(chatId, userId);
  const memberIds = Array.from(new Set(rawMemberIds));
  if (memberIds.length === 0) throw badRequest('VALIDATION_ERROR', 'Choose at least one member');
  const users = await prisma.user.findMany({ where: { id: { in: memberIds }, deletedAt: null }, select: { id: true } });
  if (users.length !== memberIds.length) throw badRequest('VALIDATION_ERROR', 'One or more members do not exist');

  const activeIds = await getActiveMemberIds(chatId);
  if (activeIds.length + memberIds.length > 250) throw badRequest('VALIDATION_ERROR', 'A group can have at most 250 members');
  const added: string[] = [];

  for (const memberId of memberIds) {
    if (activeIds.includes(memberId)) continue;
    await prisma.chatMember.upsert({
      where: { chatId_userId: { chatId, userId: memberId } },
      create: { chatId, userId: memberId, role: 'MEMBER' },
      update: { leftAt: null, joinedAt: new Date(), role: 'MEMBER' },
    });
    added.push(memberId);
  }
  if (added.length === 0) throw conflict('Those users are already members');

  joinUsersToChat(added, chatId);
  for (const memberId of added) await broadcastChat(chatId, 'chat:new', { onlyForUserId: memberId });
  for (const existingId of activeIds) await broadcastChat(chatId, 'chat:updated', { onlyForUserId: existingId });
  return loadChatForViewer(userId, chatId);
}

export async function removeGroupMember(actorId: string, chatId: string, targetId: string): Promise<void> {
  const { chat, member } = await requireActiveMembership(chatId, actorId);
  if (chat.type !== 'GROUP') throw forbidden('This action is only available in group chats');
  if (actorId !== targetId && member.role !== 'ADMIN') throw forbidden('Only group admins can remove members');
  const target = await prisma.chatMember.findUnique({ where: { chatId_userId: { chatId, userId: targetId } } });
  if (!target || target.leftAt !== null) throw notFound('Member not found');

  await deactivateMember(chatId, targetId);
  removeUsersFromChat([targetId], chatId);
  emitToUsers([targetId], 'chat:removed', { chatId, userId: targetId });
  const remaining = await getActiveMemberIds(chatId);
  await broadcastChat(chatId, 'chat:updated', { onlyForUserId: actorId });
  for (const memberId of remaining) {
    if (memberId !== actorId) await broadcastChat(chatId, 'chat:updated', { onlyForUserId: memberId });
  }
}

export async function setGroupAdmin(actorId: string, chatId: string, targetId: string, makeAdmin: boolean): Promise<ChatDTO> {
  await requireGroupAdmin(chatId, actorId);
  const target = await prisma.chatMember.findUnique({ where: { chatId_userId: { chatId, userId: targetId } } });
  if (!target || target.leftAt !== null) throw notFound('Member not found');
  if (!makeAdmin && target.role === 'ADMIN') {
    const admins = await prisma.chatMember.count({ where: { chatId, leftAt: null, role: 'ADMIN' } });
    if (admins <= 1) throw conflict('A group needs at least one admin');
  }
  await prisma.chatMember.update({ where: { id: target.id }, data: { role: makeAdmin ? 'ADMIN' : 'MEMBER' } });
  await ensureGroupHasAdmin(chatId);
  await broadcastChat(chatId, 'chat:updated');
  return loadChatForViewer(actorId, chatId);
}

/* ------------------------------------------------------------------ */
/* Per-member settings                                                 */
/* ------------------------------------------------------------------ */

export interface ChatSettingsInput {
  isPinned?: boolean;
  isArchived?: boolean;
  isMuted?: boolean;
  mutedUntil?: string | null;
  notificationLevel?: NotificationLevel;
}

const NOTIFICATION_LEVELS = new Set<NotificationLevel>(['ALL', 'MENTIONS', 'NONE']);

export async function updateChatSettings(userId: string, chatId: string, input: ChatSettingsInput): Promise<ChatDTO> {
  const { member } = await requireActiveMembership(chatId, userId);
  const data: Prisma.ChatMemberUpdateInput = {};

  if (input.isPinned !== undefined) data.isPinned = input.isPinned;
  if (input.isArchived !== undefined) data.isArchived = input.isArchived;
  if (input.notificationLevel !== undefined) {
    if (!NOTIFICATION_LEVELS.has(input.notificationLevel)) throw badRequest('VALIDATION_ERROR', 'Invalid notification level');
    data.notificationLevel = input.notificationLevel;
  }
  if (input.mutedUntil !== undefined) {
    if (input.mutedUntil === null) {
      data.mutedUntil = null;
    } else {
      const date = new Date(input.mutedUntil);
      if (Number.isNaN(date.getTime())) throw badRequest('VALIDATION_ERROR', 'Invalid mute end date');
      data.mutedUntil = date;
      data.isMuted = true;
    }
  }
  if (input.isMuted !== undefined) {
    data.isMuted = input.isMuted;
    if (!input.isMuted) data.mutedUntil = null;
  }
  if (Object.keys(data).length === 0) throw badRequest('VALIDATION_ERROR', 'Nothing to update');

  const updated = await prisma.chatMember.update({ where: { id: member.id }, data });
  const mutedActive = updated.isMuted && (updated.mutedUntil === null || updated.mutedUntil > new Date());
  if (updated.isMuted && !mutedActive) {
    await prisma.chatMember.update({ where: { id: member.id }, data: { isMuted: false, mutedUntil: null } });
  }
  const chat = await prisma.chat.findUniqueOrThrow({ where: { id: chatId }, include: chatInclude });
  const [dto] = await serializeChats(userId, [chat]);
  if (!dto) throw notFound('Chat not found');
  emitToUsers([userId], 'chat:updated', dto);
  return dto;
}

/** Called after account deletion: remove the user from chats without deleting history. */
export async function leaveAllChats(userId: string): Promise<void> {
  const memberships = await prisma.chatMember.findMany({ where: { userId, leftAt: null }, select: { chatId: true } });
  for (const membership of memberships) {
    await prisma.chatMember.updateMany({ where: { chatId: membership.chatId, userId }, data: { leftAt: new Date() } });
    await ensureGroupHasAdmin(membership.chatId);
    await broadcastChat(membership.chatId, 'chat:updated');
  }
}

export type { ChatMember };
