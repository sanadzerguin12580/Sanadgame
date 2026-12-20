import { composePhone, formatCallDuration, formatCountdown, formatDayLabel, formatDuration, formatListTimestamp, initialsFor, isSameCalendarDay } from '../format';
import { shortAge, storyFontStyle } from '../story';
import { chatDisplay, previewLabels, previewText } from '../chat';
import type { ChatDTO } from '@chat/shared';

describe('formatDuration', () => {
  it('formats milliseconds as m:ss', () => {
    expect(formatDuration(0)).toBe('0:00');
    expect(formatDuration(999)).toBe('0:01');
    expect(formatDuration(65_000)).toBe('1:05');
    expect(formatDuration(-5)).toBe('0:00');
  });
});

describe('formatCallDuration', () => {
  it('formats seconds with and without hours', () => {
    expect(formatCallDuration(5)).toBe('0:05');
    expect(formatCallDuration(75)).toBe('1:15');
    expect(formatCallDuration(3661)).toBe('1:01:01');
  });
});

describe('formatCountdown', () => {
  it('formats resend countdowns as m:ss and rounds up', () => {
    expect(formatCountdown(60)).toBe('1:00');
    expect(formatCountdown(59.2)).toBe('1:00');
    expect(formatCountdown(0)).toBe('0:00');
  });
});

describe('composePhone', () => {
  it('removes the leading zero and non digits of the local number', () => {
    expect(composePhone('+213', '0555 12 34 56')).toBe('+213555123456');
    expect(composePhone('213', '555123456')).toBe('+213555123456');
    expect(composePhone('+33', '06 12 34 56 78')).toBe('+33612345678');
  });
});

describe('initialsFor', () => {
  it('uses the first letters of the first and last names', () => {
    expect(initialsFor('Amina Benali')).toBe('AB');
    expect(initialsFor('yacine')).toBe('Y');
    expect(initialsFor('   ')).toBe('?');
  });
});

describe('timestamps', () => {
  const now = new Date('2026-03-15T15:00:00.000Z');

  it('shows the clock time for today', () => {
    const today = new Date('2026-03-15T11:30:00.000Z').toISOString();
    expect(formatListTimestamp(today, 'en', now, 'Yesterday')).toMatch(/\d{1,2}:\d{2}/);
  });

  it('shows the yesterday label for yesterday', () => {
    const yesterday = new Date('2026-03-14T11:30:00.000Z').toISOString();
    expect(formatListTimestamp(yesterday, 'en', now, 'Yesterday')).toBe('Yesterday');
  });

  it('returns an empty string for an invalid date', () => {
    expect(formatListTimestamp('not-a-date', 'en', now, 'Yesterday')).toBe('');
  });

  it('returns Today and Yesterday for day separators', () => {
    expect(formatDayLabel(new Date('2026-03-15T09:00:00.000Z').toISOString(), 'en', 'Today', 'Yesterday', now)).toBe('Today');
    expect(formatDayLabel(new Date('2026-03-14T09:00:00.000Z').toISOString(), 'en', 'Today', 'Yesterday', now)).toBe('Yesterday');
  });

  it('compares calendar days', () => {
    expect(isSameCalendarDay('2026-03-15T00:01:00.000Z', '2026-03-15T23:59:00.000Z')).toBe(true);
    expect(isSameCalendarDay('2026-03-15T23:59:00.000Z', '2026-03-16T00:01:00.000Z')).toBe(false);
  });
});

describe('story helpers', () => {
  it('formats short ages', () => {
    const now = Date.parse('2026-03-15T12:00:00.000Z');
    expect(shortAge('2026-03-15T11:59:30.000Z', now)).toBe('30s');
    expect(shortAge('2026-03-15T11:30:00.000Z', now)).toBe('30m');
    expect(shortAge('2026-03-15T09:00:00.000Z', now)).toBe('3h');
    expect(shortAge('2026-03-13T12:00:00.000Z', now)).toBe('2d');
  });

  it('maps story font keys to text styles', () => {
    expect(storyFontStyle('serif')).toEqual({ fontFamily: 'serif' });
    expect(storyFontStyle('bold')).toEqual({ fontWeight: '900' });
    expect(storyFontStyle(null)).toEqual({});
    expect(storyFontStyle('unknown')).toEqual({});
  });
});

describe('chatDisplay', () => {
  const member = (userId: string, name: string, role: 'MEMBER' | 'ADMIN' = 'MEMBER'): ChatDTO['members'][number] => ({
    userId,
    role,
    user: { id: userId, name, avatarMediaId: null },
    joinedAt: '2026-01-01T00:00:00.000Z',
    lastReadAt: null,
    notificationLevel: 'ALL',
  });
  const base: ChatDTO = {
    id: 'c1',
    type: 'PRIVATE',
    name: null,
    avatarMediaId: null,
    createdById: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    members: [member('me', 'Me'), member('other', 'Yacine B')],
    lastMessage: null,
    unreadCount: 0,
    isPinned: false,
    isArchived: false,
    isMuted: false,
    mutedUntil: null,
    notificationLevel: 'ALL',
  };
  const labels = { deletedUser: 'Deleted account', unknown: 'Unknown' };

  it('uses the other member for private chats', () => {
    const info = chatDisplay(base, 'me', labels);
    expect(info.title).toBe('Yacine B');
    expect(info.peerId).toBe('other');
    expect(info.avatarMediaId).toBeNull();
  });

  it('falls back to the deleted label when the peer has no name', () => {
    const chat: ChatDTO = { ...base, members: [member('me', 'Me'), member('other', '')] };
    expect(chatDisplay(chat, 'me', labels).title).toBe('Deleted account');
  });

  it('uses the group name, or the first names of the members when the group has no name', () => {
    const group: ChatDTO = { ...base, type: 'GROUP', name: 'Family', members: [member('me', 'Me'), member('a', 'Amina Z'), member('b', 'Karim T')] };
    expect(chatDisplay(group, 'me', labels).title).toBe('Family');
    expect(chatDisplay({ ...group, name: null }, 'me', labels).title).toBe('Amina, Karim');
  });
});

describe('previewText', () => {
  const labels = previewLabels((key) => `[${key}]`);

  it('returns labels for media previews without text', () => {
    expect(previewText({ type: 'IMAGE' }, labels)).toBe('[msgPhoto]');
    expect(previewText({ type: 'VIDEO' }, labels)).toBe('[msgVideo]');
    expect(previewText({ type: 'AUDIO' }, labels)).toBe('[msgVoice]');
    expect(previewText({ type: 'STICKER' }, labels)).toBe('[msgSticker]');
  });

  it('returns text for text previews and combines captions with the media label', () => {
    expect(previewText({ type: 'TEXT', text: 'hi' }, labels)).toBe('hi');
    expect(previewText({ type: 'IMAGE', text: 'sunset' }, labels)).toBe('[msgPhoto] · sunset');
  });

  it('returns the deleted label for deleted previews', () => {
    expect(previewText({ type: 'TEXT', text: 'hi', deleted: true }, labels)).toBe('[msgDeleted]');
    expect(previewText(null, labels)).toBe('');
  });
});
