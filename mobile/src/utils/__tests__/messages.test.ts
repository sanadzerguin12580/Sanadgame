import type { ChatDTO, MessageDTO } from '@chat/shared';
import {
  applyDeleted,
  applyReceipt,
  deliveryStatus,
  describeMessage,
  mergeMessages,
  needsUpload,
  normalizeWaveform,
  randomClientId,
  removeMessage,
  sortChats,
  totalUnread,
  trimHistory,
  upsertMessage,
  validateOutgoingText,
  type PreviewLabels,
} from '../messages';

const labels: PreviewLabels = {
  you: 'You',
  photo: 'Photo',
  video: 'Video',
  voice: 'Voice message',
  document: 'Document',
  location: 'Location',
  contact: 'Contact',
  sticker: 'Sticker',
  deleted: 'This message was deleted',
};

function makeMessage(overrides: Partial<MessageDTO> & { id: string }): MessageDTO {
  return {
    chatId: 'chat-1',
    senderId: 'me',
    clientId: `c-${overrides.id}`,
    type: 'TEXT',
    payload: { text: 'hello' },
    replyToId: null,
    forwardedFromId: null,
    createdAt: '2026-01-01T10:00:00.000Z',
    editedAt: null,
    deletedAt: null,
    reactions: [],
    deliveredTo: [],
    readBy: [],
    ...overrides,
  };
}

function makeChat(overrides: Partial<ChatDTO> & { id: string }): ChatDTO {
  return {
    type: 'PRIVATE',
    name: null,
    avatarMediaId: null,
    createdById: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    members: [
      { userId: 'me', role: 'MEMBER', user: { id: 'me', name: 'Me', avatarMediaId: null }, joinedAt: '2026-01-01T00:00:00.000Z', lastReadAt: null, notificationLevel: 'ALL' },
      { userId: 'other', role: 'MEMBER', user: { id: 'other', name: 'Other', avatarMediaId: null }, joinedAt: '2026-01-01T00:00:00.000Z', lastReadAt: null, notificationLevel: 'ALL' },
    ],
    lastMessage: null,
    unreadCount: 0,
    isPinned: false,
    isArchived: false,
    isMuted: false,
    mutedUntil: null,
    notificationLevel: 'ALL',
    ...overrides,
  };
}

describe('upsertMessage', () => {
  it('inserts messages in chronological order', () => {
    const later = makeMessage({ id: 'b', createdAt: '2026-01-01T10:05:00.000Z' });
    const earlier = makeMessage({ id: 'a', createdAt: '2026-01-01T10:00:00.000Z' });
    const result = upsertMessage(upsertMessage([], later), earlier);
    expect(result.map((m) => m.id)).toEqual(['a', 'b']);
  });

  it('does not mutate the input list', () => {
    const list = [makeMessage({ id: 'a' })];
    const result = upsertMessage(list, makeMessage({ id: 'b', createdAt: '2026-01-01T10:01:00.000Z' }));
    expect(list).toHaveLength(1);
    expect(result).toHaveLength(2);
  });

  it('replaces the optimistic local message when the server version arrives (same clientId)', () => {
    const local = makeMessage({ id: 'local:m-1', clientId: 'm-1' });
    const server = makeMessage({ id: 'server-1', clientId: 'm-1', createdAt: '2026-01-01T10:00:01.000Z' });
    const result = upsertMessage([local], server);
    expect(result).toHaveLength(1);
    expect(result[0]?.id).toBe('server-1');
  });

  it('keeps a pending local message when a server message with another clientId arrives', () => {
    const local = makeMessage({ id: 'local:m-1', clientId: 'm-1' });
    const server = makeMessage({ id: 'server-2', clientId: 'm-2', senderId: 'other', createdAt: '2026-01-01T10:00:02.000Z' });
    const result = upsertMessage([local], server);
    expect(result.map((m) => m.id)).toEqual(['local:m-1', 'server-2']);
  });

  it('replaces an existing server message with its updated version', () => {
    const original = makeMessage({ id: 'a' });
    const edited = { ...original, payload: { text: 'edited' }, editedAt: '2026-01-01T10:02:00.000Z' };
    const result = upsertMessage([original], edited);
    expect(result).toHaveLength(1);
    expect(result[0]?.payload.text).toBe('edited');
  });
});

describe('mergeMessages', () => {
  it('merges pages without duplicates', () => {
    const existing = [makeMessage({ id: 'b', createdAt: '2026-01-01T10:02:00.000Z' }), makeMessage({ id: 'c', createdAt: '2026-01-01T10:03:00.000Z' })];
    const older = [makeMessage({ id: 'a', createdAt: '2026-01-01T10:01:00.000Z' }), makeMessage({ id: 'b', createdAt: '2026-01-01T10:02:00.000Z' })];
    const result = mergeMessages(existing, older);
    expect(result.map((m) => m.id)).toEqual(['a', 'b', 'c']);
  });
});

describe('removeMessage', () => {
  it('returns a list without the given id', () => {
    const result = removeMessage([makeMessage({ id: 'a' }), makeMessage({ id: 'b' })], 'a');
    expect(result.map((m) => m.id)).toEqual(['b']);
  });
});

describe('applyDeleted', () => {
  it('removes the message for "delete for me"', () => {
    const result = applyDeleted([makeMessage({ id: 'a' })], 'a', false);
    expect(result).toHaveLength(0);
  });

  it('leaves a tombstone for "delete for everyone"', () => {
    const message = makeMessage({ id: 'a', reactions: [{ emoji: '❤️', userId: 'other', createdAt: '2026-01-01T10:00:00.000Z' }] });
    const result = applyDeleted([message], 'a', true);
    expect(result).toHaveLength(1);
    expect(result[0]?.payload).toEqual({});
    expect(result[0]?.deletedAt).toBeTruthy();
    expect(result[0]?.reactions).toEqual([]);
    expect(result[0]?.replyTo).toBeNull();
  });
});

describe('applyReceipt', () => {
  it('adds the reader and keeps arrays unique', () => {
    const message = makeMessage({ id: 'a', senderId: 'me' });
    const once = applyReceipt([message], ['a'], 'other', 'read');
    const twice = applyReceipt(once, ['a'], 'other', 'read');
    expect(twice[0]?.readBy).toEqual(['other']);
    expect(twice[0]?.deliveredTo).toEqual(['other']);
  });

  it('ignores receipts for messages sent by the reader', () => {
    const message = makeMessage({ id: 'a', senderId: 'other' });
    const result = applyReceipt([message], ['a'], 'other', 'read');
    expect(result[0]?.readBy).toEqual([]);
  });

  it('ignores receipts for other messages', () => {
    const message = makeMessage({ id: 'a', senderId: 'me' });
    const result = applyReceipt([message], ['b'], 'other', 'delivered');
    expect(result[0]?.deliveredTo).toEqual([]);
  });
});

describe('deliveryStatus', () => {
  const chat = makeChat({ id: 'chat-1' });

  it('returns sending for optimistic local messages', () => {
    expect(deliveryStatus(makeMessage({ id: 'local:m-1' }), chat, 'me')).toBe('sending');
  });

  it('returns sent when nobody received the message yet', () => {
    expect(deliveryStatus(makeMessage({ id: 'a' }), chat, 'me')).toBe('sent');
  });

  it('returns delivered when every other member received it', () => {
    expect(deliveryStatus(makeMessage({ id: 'a', deliveredTo: ['other'] }), chat, 'me')).toBe('delivered');
  });

  it('returns read when every other member read it', () => {
    expect(deliveryStatus(makeMessage({ id: 'a', deliveredTo: ['other'], readBy: ['other'] }), chat, 'me')).toBe('read');
  });

  it('requires all members of a group to read before showing read', () => {
    const group = makeChat({
      id: 'g1',
      type: 'GROUP',
      members: [
        { userId: 'me', role: 'ADMIN', user: { id: 'me', name: 'Me', avatarMediaId: null }, joinedAt: '2026-01-01T00:00:00.000Z', lastReadAt: null, notificationLevel: 'ALL' },
        { userId: 'u1', role: 'MEMBER', user: { id: 'u1', name: 'U1', avatarMediaId: null }, joinedAt: '2026-01-01T00:00:00.000Z', lastReadAt: null, notificationLevel: 'ALL' },
        { userId: 'u2', role: 'MEMBER', user: { id: 'u2', name: 'U2', avatarMediaId: null }, joinedAt: '2026-01-01T00:00:00.000Z', lastReadAt: null, notificationLevel: 'ALL' },
      ],
    });
    const partiallyRead = makeMessage({ id: 'a', deliveredTo: ['u1', 'u2'], readBy: ['u1'] });
    expect(deliveryStatus(partiallyRead, group, 'me')).toBe('delivered');
    const allRead = { ...partiallyRead, readBy: ['u1', 'u2'] };
    expect(deliveryStatus(allRead, group, 'me')).toBe('read');
  });

  it('returns sent for messages sent by other people', () => {
    expect(deliveryStatus(makeMessage({ id: 'a', senderId: 'other' }), chat, 'me')).toBe('sent');
  });
});

describe('describeMessage', () => {
  it('describes text, media and special messages', () => {
    expect(describeMessage(makeMessage({ id: 'a', payload: { text: 'Salut' } }), labels)).toBe('Salut');
    expect(describeMessage(makeMessage({ id: 'a', type: 'IMAGE', payload: { media: { mediaId: 'm', mime: 'image/jpeg', size: 10, kind: 'IMAGE' } } }), labels)).toBe('Photo');
    expect(describeMessage(makeMessage({ id: 'a', type: 'DOCUMENT', payload: { media: { mediaId: 'm', mime: 'application/pdf', size: 10, kind: 'DOCUMENT', name: 'cv.pdf' } } }), labels)).toBe('Document · cv.pdf');
    expect(describeMessage(makeMessage({ id: 'a', type: 'STICKER', payload: { sticker: { stickerId: 's', builtinEmoji: '😀' } } }), labels)).toBe('😀');
    expect(describeMessage(makeMessage({ id: 'a', deletedAt: '2026-01-01T11:00:00.000Z' }), labels)).toBe('This message was deleted');
    expect(describeMessage(null, labels)).toBe('');
  });
});

describe('needsUpload', () => {
  it('is true only for file-backed message types', () => {
    expect(needsUpload('IMAGE')).toBe(true);
    expect(needsUpload('VIDEO')).toBe(true);
    expect(needsUpload('AUDIO')).toBe(true);
    expect(needsUpload('DOCUMENT')).toBe(true);
    expect(needsUpload('TEXT')).toBe(false);
    expect(needsUpload('STICKER')).toBe(false);
  });
});

describe('sortChats and totalUnread', () => {
  it('puts pinned chats first and then sorts by updatedAt', () => {
    const a = makeChat({ id: 'a', updatedAt: '2026-01-01T10:00:00.000Z' });
    const b = makeChat({ id: 'b', updatedAt: '2026-01-02T10:00:00.000Z' });
    const pinned = makeChat({ id: 'p', updatedAt: '2025-12-31T10:00:00.000Z', isPinned: true });
    expect(sortChats([a, b, pinned]).map((c) => c.id)).toEqual(['p', 'b', 'a']);
  });

  it('sums unread counts of non-archived chats', () => {
    const chats = [makeChat({ id: 'a', unreadCount: 2 }), makeChat({ id: 'b', unreadCount: 3, isArchived: true }), makeChat({ id: 'c', unreadCount: 1 })];
    expect(totalUnread(chats)).toBe(3);
  });
});

describe('trimHistory', () => {
  it('keeps the newest messages and never drops pending local messages', () => {
    const server = Array.from({ length: 10 }, (_, index) => makeMessage({ id: `s${index}`, createdAt: `2026-01-01T10:${String(index).padStart(2, '0')}:00.000Z` }));
    const local = makeMessage({ id: 'local:m-1', clientId: 'm-1', createdAt: '2026-01-01T10:09:30.000Z' });
    const result = trimHistory([...server, local], 5);
    expect(result).toHaveLength(5);
    expect(result.some((m) => m.id === 'local:m-1')).toBe(true);
    expect(result.some((m) => m.id === 's0')).toBe(false);
    expect(result[result.length - 1]?.id).toBe('local:m-1');
  });
});

describe('validateOutgoingText', () => {
  it('trims and accepts valid text', () => {
    expect(validateOutgoingText('  hello \r\nworld  ', 100)).toEqual({ ok: true, text: 'hello \nworld' });
  });

  it('rejects empty text', () => {
    expect(validateOutgoingText('   \n ', 100)).toEqual({ ok: false, reason: 'empty' });
  });

  it('rejects text longer than the limit', () => {
    expect(validateOutgoingText('a'.repeat(101), 100)).toEqual({ ok: false, reason: 'too_long' });
  });
});

describe('normalizeWaveform', () => {
  it('returns an empty array without samples', () => {
    expect(normalizeWaveform([], 32)).toEqual([]);
  });

  it('returns normalized bars between 0.05 and 1', () => {
    const samples = Array.from({ length: 320 }, (_, index) => -60 + (index % 61));
    const bars = normalizeWaveform(samples, 32);
    expect(bars).toHaveLength(32);
    for (const value of bars) {
      expect(value).toBeGreaterThanOrEqual(0.05);
      expect(value).toBeLessThanOrEqual(1);
    }
  });

  it('never returns more bars than requested', () => {
    const bars = normalizeWaveform([-10, -20, -30, -40], 2);
    expect(bars.length).toBeLessThanOrEqual(2);
  });

  it('handles invalid samples safely', () => {
    const bars = normalizeWaveform([Number.NaN, -60, 0], 8);
    expect(bars.every((value) => value >= 0.05 && value <= 1)).toBe(true);
  });
});

describe('randomClientId', () => {
  it('creates unique ids between 8 and 80 characters', () => {
    const first = randomClientId('m');
    const second = randomClientId('m');
    expect(first).not.toBe(second);
    expect(first.length).toBeGreaterThanOrEqual(8);
    expect(first.length).toBeLessThanOrEqual(80);
    expect(first.startsWith('m-')).toBe(true);
  });
});
