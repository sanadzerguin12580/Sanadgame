import { buildPhone, cleanText, normalizeMessagePayload, normalizePhone, parseInput, phoneSchema, reactionEmojiSchema, textField, normalizeNoteItems, noteInputSchema } from '../../src/services/validation';
import { AppError } from '../../src/lib/errors';

function expectAppError(fn: () => unknown, code: string): AppError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe(code);
    return error as AppError;
  }
  throw new Error('Expected function to throw');
}

describe('phone helpers', () => {
  it('normalizes separators and 00 prefixes', () => {
    expect(normalizePhone('00213 555 12 34 56')).toBe('+213555123456');
    expect(normalizePhone('+213 (555) 12-34-56')).toBe('+213555123456');
  });

  it('builds an E.164 number from a dial code and local number', () => {
    expect(buildPhone('+213', '0555123456')).toBe('+213555123456');
    expect(buildPhone('213', '555123456')).toBe('+213555123456');
    expect(buildPhone('+33', '06 12 34 56 78')).toBe('+33612345678');
  });

  it('rejects invalid phone numbers', () => {
    expect(parseInput(phoneSchema, '+213555123456')).toBe('+213555123456');
    expectAppError(() => parseInput(phoneSchema, '12345'), 'VALIDATION_ERROR');
    expectAppError(() => parseInput(phoneSchema, '+0123456789'), 'VALIDATION_ERROR');
    expectAppError(() => parseInput(phoneSchema, ''), 'VALIDATION_ERROR');
  });
});

describe('text helpers', () => {
  it('trims text and strips control characters', () => {
    expect(cleanText('  hello\u0000 world  ', 1, 100, 'Text')).toBe('hello world');
    expect(cleanText('line1\r\nline2', 1, 100, 'Text')).toBe('line1\nline2');
  });

  it('rejects empty, too long or non-string values', () => {
    expectAppError(() => cleanText('   ', 1, 100, 'Text'), 'VALIDATION_ERROR');
    expectAppError(() => cleanText('x'.repeat(101), 1, 100, 'Text'), 'VALIDATION_ERROR');
    expectAppError(() => cleanText(42, 1, 100, 'Text'), 'VALIDATION_ERROR');
  });

  it('validates through the zod text field', () => {
    expect(textField(1, 10, 'Name').parse('  Amina  ')).toBe('Amina');
    expect(() => textField(1, 3, 'Name').parse('Amina')).toThrow();
  });
});

describe('message payload normalization', () => {
  it('accepts a normal text message', () => {
    expect(normalizeMessagePayload('TEXT', { text: '  Salam  ' })).toEqual({ text: 'Salam' });
  });

  it('rejects empty and overly long text', () => {
    expectAppError(() => normalizeMessagePayload('TEXT', { text: '   ' }), 'VALIDATION_ERROR');
    expectAppError(() => normalizeMessagePayload('TEXT', { text: 'a'.repeat(4097) }), 'VALIDATION_ERROR');
  });

  it('rejects unknown extra fields', () => {
    expectAppError(() => normalizeMessagePayload('TEXT', { text: 'hi', admin: true }), 'VALIDATION_ERROR');
  });

  it('requires media for media messages and optional captions', () => {
    const media = { mediaId: '11111111-1111-4111-8111-111111111111', mime: 'image/png', size: 100, kind: 'IMAGE' as const };
    expect(normalizeMessagePayload('IMAGE', { media })).toEqual({ media });
    expect(normalizeMessagePayload('IMAGE', { media, text: ' My photo ' })).toEqual({ media, text: 'My photo' });
    expectAppError(() => normalizeMessagePayload('IMAGE', {}), 'VALIDATION_ERROR');
    expectAppError(() => normalizeMessagePayload('AUDIO', {}), 'VALIDATION_ERROR');
  });

  it('validates location and contact messages', () => {
    expect(normalizeMessagePayload('LOCATION', { location: { latitude: 36.75, longitude: 3.05 } })).toEqual({ location: { latitude: 36.75, longitude: 3.05 } });
    expectAppError(() => normalizeMessagePayload('LOCATION', { location: { latitude: 200, longitude: 3 } }), 'VALIDATION_ERROR');
    expect(normalizeMessagePayload('CONTACT', { contact: { name: 'Sara', phone: '+213555000003' } })).toEqual({ contact: { name: 'Sara', phone: '+213555000003' } });
    expectAppError(() => normalizeMessagePayload('CONTACT', { contact: { name: 'Sara', phone: 'abc' } }), 'VALIDATION_ERROR');
  });

  it('validates sticker messages', () => {
    const sticker = { stickerId: '22222222-2222-4222-8222-222222222222', builtinEmoji: '😂' };
    expect(normalizeMessagePayload('STICKER', { sticker })).toEqual({ sticker });
    expectAppError(() => normalizeMessagePayload('STICKER', { sticker: { stickerId: 'not-a-uuid' } }), 'VALIDATION_ERROR');
  });

  it('accepts only single emoji reactions', () => {
    expect(() => reactionEmojiSchema.parse('👍')).not.toThrow();
    expect(() => reactionEmojiSchema.parse('❤️')).not.toThrow();
    expect(() => reactionEmojiSchema.parse('abc')).toThrow();
    expect(() => reactionEmojiSchema.parse('')).toThrow();
  });
});

describe('note input', () => {
  it('assigns ids and requires media on non-text items', () => {
    const item = normalizeNoteItems([{ type: 'TEXT', text: '  hello  ' }]);
    expect(item).toHaveLength(1);
    expect(item[0]?.type).toBe('TEXT');
    expect(item[0]?.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(item[0]?.text).toBe('hello');
    expectAppError(() => normalizeNoteItems([{ type: 'IMAGE' }]), 'VALIDATION_ERROR');
  });

  it('parses a note input with a default empty items list', () => {
    const parsed = noteInputSchema.parse({ title: 'Ideas' });
    expect(parsed.items).toEqual([]);
    expect(parsed.title).toBe('Ideas');
  });
});
