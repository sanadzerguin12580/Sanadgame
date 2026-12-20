import type { Chat, ChatMember } from '@prisma/client';
import { conflict, forbidden, notFound } from '../lib/errors';
import { prisma } from '../lib/prisma';

export interface ActiveMembership {
  chat: Chat;
  member: ChatMember;
}

/** Load a chat and make sure `userId` is an active member. */
export async function requireActiveMembership(chatId: string, userId: string): Promise<ActiveMembership> {
  const chat = await prisma.chat.findUnique({ where: { id: chatId } });
  if (!chat) throw notFound('Chat not found');
  const member = await prisma.chatMember.findUnique({ where: { chatId_userId: { chatId, userId } } });
  if (!member || member.leftAt !== null) throw forbidden('You are not a member of this chat');
  return { chat, member };
}

/** Load a group chat and make sure `userId` is an active admin. */
export async function requireGroupAdmin(chatId: string, userId: string): Promise<ActiveMembership> {
  const result = await requireActiveMembership(chatId, userId);
  if (result.chat.type !== 'GROUP') throw forbidden('This action is only available in group chats');
  if (result.member.role !== 'ADMIN') throw forbidden('Only group admins can do this');
  return result;
}

export async function getActiveMemberIds(chatId: string): Promise<string[]> {
  const members = await prisma.chatMember.findMany({ where: { chatId, leftAt: null }, select: { userId: true } });
  return members.map((member) => member.userId);
}

/** Find the private chat between two users, if it exists. */
export async function findPrivateChat(userA: string, userB: string): Promise<Chat | null> {
  return prisma.chat.findFirst({
    where: {
      type: 'PRIVATE',
      AND: [{ members: { some: { userId: userA } } }, { members: { some: { userId: userB } } }],
    },
  });
}

/** Return the private chat id for two users, creating the chat when needed. */
export async function getOrCreatePrivateChat(userA: string, userB: string): Promise<Chat> {
  const existing = await findPrivateChat(userA, userB);
  if (existing) return existing;
  try {
    return await prisma.chat.create({
      data: {
        type: 'PRIVATE',
        createdById: userA,
        members: { create: [{ userId: userA }, { userId: userB }] },
      },
    });
  } catch (error) {
    const retry = await findPrivateChat(userA, userB);
    if (retry) return retry;
    throw error;
  }
}

/** Ensure the group still has at least one admin; promote the oldest member when needed. */
export async function ensureGroupHasAdmin(chatId: string): Promise<void> {
  const admins = await prisma.chatMember.count({ where: { chatId, leftAt: null, role: 'ADMIN' } });
  if (admins > 0) return;
  const candidate = await prisma.chatMember.findFirst({
    where: { chatId, leftAt: null },
    orderBy: { joinedAt: 'asc' },
  });
  if (!candidate) return;
  await prisma.chatMember.update({ where: { id: candidate.id }, data: { role: 'ADMIN' } });
}

/** Remove a member from a group and keep admin invariants. */
export async function deactivateMember(chatId: string, userId: string): Promise<void> {
  const chat = await prisma.chat.findUnique({ where: { id: chatId }, select: { type: true } });
  if (!chat) throw notFound('Chat not found');
  if (chat.type !== 'GROUP') throw conflict('You cannot leave a private chat');
  await prisma.chatMember.update({
    where: { chatId_userId: { chatId, userId } },
    data: { leftAt: new Date(), role: 'MEMBER' },
  });
  await ensureGroupHasAdmin(chatId);
}
