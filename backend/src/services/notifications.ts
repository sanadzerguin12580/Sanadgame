import type { Chat, CallType } from '@prisma/client';
import type { MessagePayload, MessageType, StoryDTO } from '@chat/shared';
import { sendPush, type PushPayload } from '../lib/fcm';
import { logger } from '../lib/logger';
import { prisma } from '../lib/prisma';

function truncate(value: string, max = 140): string {
  const compact = value.replace(/\s+/g, ' ').trim();
  return compact.length > max ? `${compact.slice(0, max - 1)}…` : compact;
}

/** Short plain-text preview used in push notifications. */
export function previewBody(type: MessageType, payload: MessagePayload): string {
  switch (type) {
    case 'TEXT':
      return truncate(payload.text ?? '');
    case 'IMAGE':
      return payload.text ? `📷 ${truncate(payload.text)}` : '📷 Photo';
    case 'VIDEO':
      return payload.text ? `🎬 ${truncate(payload.text)}` : '🎬 Video';
    case 'AUDIO':
      return '🎤 Voice message';
    case 'DOCUMENT':
      return `📄 ${truncate(payload.media?.name ?? 'Document')}`;
    case 'LOCATION':
      return '📍 Location';
    case 'CONTACT':
      return `👤 ${truncate(payload.contact?.name ?? 'Contact')}`;
    case 'STICKER':
      return 'Sticker';
    default:
      return 'New message';
  }
}

async function sendToUserIds(userIds: string[], payload: PushPayload): Promise<void> {
  if (userIds.length === 0) return;
  const tokens = await prisma.deviceToken.findMany({
    where: { userId: { in: userIds } },
    select: { token: true },
  });
  if (tokens.length === 0) return;
  const { invalidTokens } = await sendPush(
    tokens.map((row) => row.token),
    payload,
  );
  if (invalidTokens.length > 0) {
    await prisma.deviceToken.deleteMany({ where: { token: { in: invalidTokens } } });
  }
}

export interface NewMessageNotification {
  chat: Chat;
  memberIds: string[];
  senderId: string;
  senderName: string;
  messageId: string;
  type: MessageType;
  payload: MessagePayload;
}

/** Push a new-message notification to every eligible chat member. */
export async function notifyNewMessage(input: NewMessageNotification): Promise<void> {
  const recipients = input.memberIds.filter((id) => id !== input.senderId);
  if (recipients.length === 0) return;

  const [memberships, users] = await Promise.all([
    prisma.chatMember.findMany({ where: { chatId: input.chat.id, userId: { in: recipients }, leftAt: null } }),
    prisma.user.findMany({ where: { id: { in: recipients }, deletedAt: null }, select: { id: true, settings: true } }),
  ]);
  const membershipByUser = new Map(memberships.map((membership) => [membership.userId, membership]));
  const now = new Date();
  const senderName = input.senderName || 'Unknown';
  const groupName = input.chat.name || 'Group';
  const preview = previewBody(input.type, input.payload);
  const isGroup = input.chat.type === 'GROUP';

  // Split recipients by their preview setting so each group gets the right body.
  const withPreview: string[] = [];
  const withoutPreview: string[] = [];
  for (const user of users) {
    const settings = user.settings;
    if (settings && !settings.pushEnabled) continue;
    const membership = membershipByUser.get(user.id);
    if (!membership || membership.notificationLevel !== 'ALL') continue;
    if (membership.isMuted && (membership.mutedUntil === null || membership.mutedUntil > now)) continue;
    if (isGroup && settings && !settings.groupNotifications) continue;
    if (settings?.showPreview ?? true) withPreview.push(user.id);
    else withoutPreview.push(user.id);
  }

  const data = {
    type: 'message',
    chatId: input.chat.id,
    messageId: input.messageId,
    messageType: input.type,
  };

  await Promise.all([
    sendToUserIds(withPreview, { title: isGroup ? groupName : senderName, body: isGroup ? `${senderName}: ${preview}` : preview, data }),
    sendToUserIds(withoutPreview, { title: isGroup ? groupName : senderName, body: 'New message', data }),
  ]);
}

/** Notify contacts that a new story is available. */
export async function notifyNewStory(input: { story: StoryDTO; viewerIds: string[] }): Promise<void> {
  const viewers = input.viewerIds.filter((id) => id !== input.story.userId);
  if (viewers.length === 0) return;
  const users = await prisma.user.findMany({
    where: { id: { in: viewers }, deletedAt: null },
    select: { id: true, settings: true },
  });
  const eligible = users
    .filter((user) => {
      const settings = user.settings;
      if (settings && !settings.pushEnabled) return false;
      if (settings && !settings.storyNotifications) return false;
      return true;
    })
    .map((user) => user.id);
  if (eligible.length === 0) return;
  const ownerName = input.story.user.name || 'A contact';
  const body = input.story.type === 'TEXT' ? truncate(input.story.text ?? 'New status') : input.story.type === 'VIDEO' ? 'New video status' : 'New photo status';
  await sendToUserIds(eligible, {
    title: `${ownerName} added a status`,
    body,
    data: { type: 'story', storyId: input.story.id, userId: input.story.userId },
  });
}

/** Push an incoming call notification for offline or backgrounded devices. */
export async function notifyIncomingCall(input: { calleeId: string; callId: string; callerId: string; callerName: string; callType: CallType }): Promise<void> {
  if (input.calleeId === input.callerId) return;
  const callerName = input.callerName || 'Unknown';
  await sendToUserIds([input.calleeId], {
    title: callerName,
    body: input.callType === 'VIDEO' ? 'Incoming video call' : 'Incoming voice call',
    data: {
      type: 'call',
      callId: input.callId,
      callType: input.callType,
      callerId: input.callerId,
      callerName,
    },
  });
}

export function logNotificationFailure(error: unknown): void {
  logger.warn({ err: error instanceof Error ? error.message : String(error) }, 'Push notification failed');
}
