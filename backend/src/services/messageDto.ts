import type { Prisma } from '@prisma/client';
import type { MessageDTO, MessagePayload, MessagePreview, MessageType, ReactionDTO, UserSummary } from '@chat/shared';
import { decryptJson } from '../lib/crypto';
import { prisma } from '../lib/prisma';
import { serializeUserSummaries } from './users';

export const messageInclude = {
  sender: true,
  reactions: true,
  receipts: true,
  replyTo: { include: { sender: true } },
} satisfies Prisma.MessageInclude;

export type MessageWithRelations = Prisma.MessageGetPayload<{ include: typeof messageInclude }>;

/** Decrypt a stored payload. Deleted or corrupt rows decrypt to an empty object. */
export function decryptPayload(ciphertext: string): MessagePayload {
  try {
    const value = decryptJson<MessagePayload>(ciphertext);
    if (value && typeof value === 'object') return value;
    return {};
  } catch {
    return {};
  }
}

export function buildPreview(message: {
  id: string;
  senderId: string;
  type: MessageType;
  ciphertext: string;
  deletedAt: Date | null;
  sender?: { name: string } | null;
}): MessagePreview {
  if (message.deletedAt) {
    return {
      id: message.id,
      senderId: message.senderId,
      senderName: message.sender?.name ?? '',
      type: message.type,
      deleted: true,
    };
  }
  const payload = decryptPayload(message.ciphertext);
  return {
    id: message.id,
    senderId: message.senderId,
    senderName: message.sender?.name ?? '',
    type: message.type,
    ...(payload.text ? { text: payload.text.slice(0, 200) } : {}),
  };
}

function receiptUserIds(receipts: Array<{ userId: string; deliveredAt: Date | null; readAt: Date | null }>, field: 'deliveredAt' | 'readAt', senderId: string): string[] {
  const ids = new Set<string>();
  for (const receipt of receipts) {
    if (receipt.userId !== senderId && receipt[field] !== null) ids.add(receipt.userId);
  }
  return Array.from(ids);
}

export interface SerializeMessageOptions {
  starred?: boolean;
  summaries?: Map<string, UserSummary>;
}

/**
 * Convert a database message into the API DTO: decrypt the payload, attach
 * sender and reply summaries and aggregate delivery / read receipts.
 */
export async function serializeMessage(
  viewerId: string,
  message: MessageWithRelations,
  options: SerializeMessageOptions = {},
): Promise<MessageDTO> {
  const deleted = message.deletedAt !== null;
  const payload: MessagePayload = deleted ? {} : decryptPayload(message.ciphertext);

  let summaries = options.summaries;
  if (!summaries) {
    summaries = await serializeUserSummaries(viewerId, [
      message.sender,
      ...(message.replyTo ? [message.replyTo.sender] : []),
    ]);
  }
  const sender: UserSummary = summaries.get(message.senderId) ?? {
    id: message.senderId,
    name: message.sender.name,
    avatarMediaId: message.sender.avatarMediaId,
    showLastSeen: false,
    lastSeenAt: null,
  };

  const reactions: ReactionDTO[] = message.reactions
    .slice()
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
    .map((reaction) => ({ emoji: reaction.emoji, userId: reaction.userId, createdAt: reaction.createdAt.toISOString() }));

  const dto: MessageDTO = {
    id: message.id,
    chatId: message.chatId,
    senderId: message.senderId,
    clientId: message.clientId,
    type: message.type,
    payload,
    replyToId: message.replyToId,
    replyTo: message.replyTo ? buildPreview(message.replyTo) : null,
    forwardedFromId: message.forwardedFromId,
    createdAt: message.createdAt.toISOString(),
    editedAt: message.editedAt ? message.editedAt.toISOString() : null,
    deletedAt: message.deletedAt ? message.deletedAt.toISOString() : null,
    sender,
    reactions,
    deliveredTo: receiptUserIds(message.receipts, 'deliveredAt', message.senderId),
    readBy: receiptUserIds(message.receipts, 'readAt', message.senderId),
  };
  if (options.starred !== undefined) dto.starred = options.starred;
  return dto;
}

/** Serialize several messages, loading all participant summaries in one query. */
export async function serializeMessages(
  viewerId: string,
  messages: MessageWithRelations[],
  starredIds?: Set<string>,
): Promise<MessageDTO[]> {
  if (messages.length === 0) return [];
  const users = new Map<string, MessageWithRelations['sender']>();
  for (const message of messages) {
    users.set(message.senderId, message.sender);
    if (message.replyTo) users.set(message.replyTo.senderId, message.replyTo.sender);
  }
  const summaries = await serializeUserSummaries(viewerId, Array.from(users.values()));
  return Promise.all(
    messages.map((message) =>
      serializeMessage(viewerId, message, {
        summaries,
        ...(starredIds ? { starred: starredIds.has(message.id) } : {}),
      }),
    ),
  );
}

export async function loadMessageWithRelations(messageId: string): Promise<MessageWithRelations | null> {
  return prisma.message.findUnique({ where: { id: messageId }, include: messageInclude });
}
