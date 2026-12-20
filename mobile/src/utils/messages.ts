import type { ChatDTO, MessageDTO, MessageType } from '@chat/shared';

/** Pure message-list helpers. All functions return new arrays and never mutate their input. */

export type DeliveryStatus = 'sending' | 'failed' | 'sent' | 'delivered' | 'read';

function timeOf(message: MessageDTO): number {
  const value = new Date(message.createdAt).getTime();
  return Number.isNaN(value) ? 0 : value;
}

function isLocalId(id: string): boolean {
  return id.startsWith('local:');
}

function sortAscending(list: MessageDTO[]): MessageDTO[] {
  return list
    .slice()
    .sort((a, b) => timeOf(a) - timeOf(b) || a.id.localeCompare(b.id));
}

/** Insert or replace a message. A server message replaces the matching optimistic local message (same clientId). */
export function upsertMessage(list: MessageDTO[], message: MessageDTO): MessageDTO[] {
  const withoutOptimistic = isLocalId(message.id)
    ? list.filter((item) => item.id !== message.id)
    : list.filter((item) => item.id !== message.id && !(isLocalId(item.id) && item.clientId === message.clientId));
  return sortAscending([...withoutOptimistic, message]);
}

/** Merge older or refreshed pages into the list without duplicates. */
export function mergeMessages(existing: MessageDTO[], incoming: MessageDTO[]): MessageDTO[] {
  let result = existing;
  for (const message of incoming) result = upsertMessage(result, message);
  return result;
}

export function removeMessage(list: MessageDTO[], messageId: string): MessageDTO[] {
  return list.filter((item) => item.id !== messageId);
}

/** Mark a message as deleted for everyone (tombstone) or remove it (delete for me). */
export function applyDeleted(list: MessageDTO[], messageId: string, deletedForEveryone: boolean): MessageDTO[] {
  if (!deletedForEveryone) return removeMessage(list, messageId);
  const now = new Date().toISOString();
  return list.map((item) =>
    item.id === messageId ? { ...item, payload: {}, deletedAt: item.deletedAt ?? now, reactions: [], replyTo: item.replyTo ?? null } : item,
  );
}

/** Apply a delivery or read receipt to the matching messages. */
export function applyReceipt(
  list: MessageDTO[],
  messageIds: string[],
  userId: string,
  status: 'delivered' | 'read',
): MessageDTO[] {
  const ids = new Set(messageIds);
  return list.map((item) => {
    if (!ids.has(item.id) || item.senderId === userId) return item;
    const deliveredTo = item.deliveredTo.includes(userId) ? item.deliveredTo : [...item.deliveredTo, userId];
    const readBy = status === 'read' && !item.readBy.includes(userId) ? [...item.readBy, userId] : item.readBy;
    return { ...item, deliveredTo, readBy };
  });
}

/** Aggregate tick status for the sender of a message. */
export function deliveryStatus(message: MessageDTO, chat: ChatDTO | undefined, myUserId: string): DeliveryStatus {
  if (message.senderId !== myUserId) return 'sent';
  if (isLocalId(message.id)) return 'sending';
  const others = (chat?.members ?? []).filter((member) => member.userId !== myUserId).map((member) => member.userId);
  if (others.length === 0) return 'sent';
  if (others.every((id) => message.readBy.includes(id))) return 'read';
  if (others.every((id) => message.deliveredTo.includes(id))) return 'delivered';
  return 'sent';
}

export interface PreviewLabels {
  you: string;
  photo: string;
  video: string;
  voice: string;
  document: string;
  location: string;
  contact: string;
  sticker: string;
  deleted: string;
}

/** One-line description of a message for chat lists and reply previews. */
export function describeMessage(message: MessageDTO | null | undefined, labels: PreviewLabels): string {
  if (!message) return '';
  if (message.deletedAt) return labels.deleted;
  const { payload } = message;
  let text = '';
  switch (message.type) {
    case 'TEXT':
      text = payload.text ?? '';
      break;
    case 'IMAGE':
      text = payload.text ? `${labels.photo} · ${payload.text}` : labels.photo;
      break;
    case 'VIDEO':
      text = payload.text ? `${labels.video} · ${payload.text}` : labels.video;
      break;
    case 'AUDIO':
      text = labels.voice;
      break;
    case 'DOCUMENT':
      text = payload.media?.name ? `${labels.document} · ${payload.media.name}` : labels.document;
      break;
    case 'LOCATION':
      text = payload.location?.address ? `${labels.location} · ${payload.location.address}` : labels.location;
      break;
    case 'CONTACT':
      text = payload.contact?.name ? `${labels.contact} · ${payload.contact.name}` : labels.contact;
      break;
    case 'STICKER':
      text = payload.sticker?.builtinEmoji ?? labels.sticker;
      break;
    default:
      text = '';
  }
  return message.senderId === '' ? text : text;
}

/** True when a message type needs a file upload before it can be sent. */
export function needsUpload(type: MessageType): boolean {
  return type === 'IMAGE' || type === 'VIDEO' || type === 'AUDIO' || type === 'DOCUMENT';
}

/** Sort chats: pinned first, then most recently updated. */
export function sortChats(chats: ChatDTO[]): ChatDTO[] {
  return chats.slice().sort((a, b) => {
    if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
    return b.updatedAt.localeCompare(a.updatedAt);
  });
}

/** Total unread messages across chats (archived chats are excluded). */
export function totalUnread(chats: ChatDTO[]): number {
  return chats.reduce((sum, chat) => (chat.isArchived ? sum : sum + chat.unreadCount), 0);
}

/** Keep the list bounded in memory: newest `limit` messages while a chat is open. */
export function trimHistory(list: MessageDTO[], limit = 400): MessageDTO[] {
  if (list.length <= limit) return list;
  const local = list.filter((item) => isLocalId(item.id));
  const server = list.filter((item) => !isLocalId(item.id));
  const kept = server.slice(server.length - Math.max(0, limit - local.length));
  return sortAscending([...kept, ...local]);
}

/** Validate that a trimmed outgoing text is sendable. */
export function validateOutgoingText(text: string, maxLength: number): { ok: true; text: string } | { ok: false; reason: 'empty' | 'too_long' } {
  const cleaned = text.replace(/\r\n/g, '\n').trim();
  if (cleaned.length === 0) return { ok: false, reason: 'empty' };
  if (cleaned.length > maxLength) return { ok: false, reason: 'too_long' };
  return { ok: true, text: cleaned };
}

/** Turn raw metering samples (dB, usually -60..0) into normalized 0..1 waveform bars. */
export function normalizeWaveform(samples: number[], bars = 32): number[] {
  if (samples.length === 0) return [];
  const dbToAmplitude = (db: number): number => {
    if (!Number.isFinite(db)) return 0;
    const clamped = Math.max(-60, Math.min(0, db));
    return (clamped + 60) / 60;
  };
  const amplitudes = samples.map(dbToAmplitude);
  const bucketSize = Math.max(1, Math.ceil(amplitudes.length / bars));
  const result: number[] = [];
  for (let index = 0; index < amplitudes.length; index += bucketSize) {
    const bucket = amplitudes.slice(index, index + bucketSize);
    const average = bucket.reduce((sum, value) => sum + value, 0) / bucket.length;
    result.push(Math.round(Math.max(0.05, Math.min(1, average)) * 100) / 100);
  }
  return result.slice(0, bars);
}

export function randomClientId(prefix = 'c'): string {
  const random = Math.random().toString(36).slice(2, 12);
  const time = Date.now().toString(36);
  return `${prefix}-${time}-${random}`.slice(0, 60);
}
