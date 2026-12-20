import { randomUUID } from 'crypto';
import { z } from 'zod';
import {
  LIMITS,
  MEDIA_KINDS,
  MESSAGE_TYPES,
  NOTE_ITEM_TYPES,
  type MessagePayload,
  type MessageType,
  type NoteItemInput,
} from '@chat/shared';
import { badRequest } from '../lib/errors';

/* ------------------------------------------------------------------ */
/* Generic helpers                                                     */
/* ------------------------------------------------------------------ */

export function parseInput<T>(schema: z.ZodType<T, z.ZodTypeDef, unknown>, data: unknown, message = 'Invalid input'): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    const first = result.error.issues[0];
    const path = first && first.path.length > 0 ? `${first.path.join('.')}: ` : '';
    throw badRequest('VALIDATION_ERROR', `${message}. ${path}${first?.message ?? ''}`.trim(), result.error.issues);
  }
  return result.data;
}

/** Remove control characters that could break UI rendering or logs. */
export function stripControlChars(value: string): string {
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
}

export function cleanText(value: unknown, min: number, max: number, label: string): string {
  if (typeof value !== 'string') {
    throw badRequest('VALIDATION_ERROR', `${label} is required`);
  }
  const cleaned = stripControlChars(value).replace(/\r\n/g, '\n').trim();
  if (cleaned.length < min) {
    throw badRequest('VALIDATION_ERROR', `${label} must contain at least ${min} character(s)`);
  }
  if (cleaned.length > max) {
    throw badRequest('VALIDATION_ERROR', `${label} must be at most ${max} characters`);
  }
  return cleaned;
}

/** Zod schema for a trimmed, length-checked text field. */
export const textField = (min: number, max: number, label: string) =>
  z.string().transform((value, ctx) => {
    const cleaned = stripControlChars(value).replace(/\r\n/g, '\n').trim();
    if (cleaned.length < min) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${label} must contain at least ${min} character(s)` });
      return z.NEVER;
    }
    if (cleaned.length > max) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${label} must be at most ${max} characters` });
      return z.NEVER;
    }
    return cleaned;
  });

/** Optional text field that becomes undefined when empty after trimming. */
export const optionalTextField = (max: number, label: string) =>
  z
    .string()
    .optional()
    .transform((value, ctx) => {
      if (value === undefined) return undefined;
      const cleaned = stripControlChars(value).replace(/\r\n/g, '\n').trim();
      if (cleaned.length === 0) return undefined;
      if (cleaned.length > max) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${label} must be at most ${max} characters` });
        return z.NEVER;
      }
      return cleaned;
    });

/* ------------------------------------------------------------------ */
/* Phone                                                               */
/* ------------------------------------------------------------------ */

const E164 = /^\+[1-9]\d{7,14}$/;

export const phoneSchema = z
  .string()
  .transform((value) => normalizePhone(value))
  .pipe(z.string().regex(E164, 'Phone number must use international format, for example +213555123456'));

/** Normalize a typed phone number: remove separators, convert 00 to +. */
export function normalizePhone(input: string): string {
  const compact = input.replace(/[\s\-().]/g, '');
  if (compact.startsWith('00')) return `+${compact.slice(2)}`;
  return compact;
}

/** Build an E.164 number from a dial code (default +213) and a local number. */
export function buildPhone(dialCode: string, localNumber: string): string {
  const dial = dialCode.startsWith('+') ? dialCode : `+${dialCode}`;
  const local = localNumber.replace(/\D/g, '').replace(/^0+/, '');
  return `${dial}${local}`;
}

/* ------------------------------------------------------------------ */
/* Media references                                                    */
/* ------------------------------------------------------------------ */

export const mediaRefInputSchema = z.object({
  mediaId: z.string().uuid(),
  mime: z.string().min(3).max(100),
  size: z.number().int().min(0).max(120 * 1024 * 1024),
  kind: z.enum(MEDIA_KINDS),
  name: z.string().max(200).optional(),
  width: z.number().int().positive().max(20_000).optional(),
  height: z.number().int().positive().max(20_000).optional(),
  durationMs: z.number().int().min(0).max(3_600_000).optional(),
  waveform: z.array(z.number().min(0).max(1)).max(240).optional(),
});

export type MediaRefInput = z.infer<typeof mediaRefInputSchema>;

/* ------------------------------------------------------------------ */
/* Message payloads                                                    */
/* ------------------------------------------------------------------ */

const locationSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  address: z.string().max(200).optional(),
});

const contactSchema = z.object({
  name: textField(1, 80, 'Contact name'),
  phone: z
    .string()
    .transform((value) => value.trim())
    .pipe(z.string().min(3).max(24).regex(/^[+0-9()\-\s]+$/, 'Contact phone is invalid')),
});

const stickerSchema = z.object({
  stickerId: z.string().uuid(),
  name: z.string().max(80).optional(),
  emoji: z.string().max(16).optional(),
  media: mediaRefInputSchema.optional(),
  builtinEmoji: z.string().max(16).optional(),
});

export const rawMessagePayloadSchema = z
  .object({
    text: z.string().max(20_000).optional(),
    media: mediaRefInputSchema.optional(),
    sticker: stickerSchema.optional(),
    location: locationSchema.optional(),
    contact: contactSchema.optional(),
  })
  .strict();

export const messageTypeSchema = z.enum(MESSAGE_TYPES);

export function normalizeMessagePayload(type: MessageType, raw: unknown): MessagePayload {
  const outer = parseInput(rawMessagePayloadSchema, raw ?? {}, 'Invalid message payload');

  switch (type) {
    case 'TEXT': {
      const text = cleanText(outer.text, 1, LIMITS.MESSAGE_TEXT_MAX, 'Message text');
      return { text };
    }
    case 'IMAGE':
    case 'VIDEO':
    case 'DOCUMENT': {
      if (!outer.media) throw badRequest('VALIDATION_ERROR', `A ${type.toLowerCase()} message needs media`);
      const caption = outer.text === undefined ? '' : stripControlChars(outer.text).trim();
      if (caption.length > LIMITS.CAPTION_MAX) {
        throw badRequest('VALIDATION_ERROR', `Caption must be at most ${LIMITS.CAPTION_MAX} characters`);
      }
      return caption.length > 0 ? { text: caption, media: outer.media } : { media: outer.media };
    }
    case 'AUDIO': {
      if (!outer.media) throw badRequest('VALIDATION_ERROR', 'A voice message needs media');
      return { media: outer.media };
    }
    case 'LOCATION': {
      if (!outer.location) throw badRequest('VALIDATION_ERROR', 'A location message needs coordinates');
      return { location: outer.location };
    }
    case 'CONTACT': {
      if (!outer.contact) throw badRequest('VALIDATION_ERROR', 'A contact message needs a contact');
      return { contact: outer.contact };
    }
    case 'STICKER': {
      if (!outer.sticker) throw badRequest('VALIDATION_ERROR', 'A sticker message needs a sticker');
      return { sticker: outer.sticker };
    }
    default:
      throw badRequest('VALIDATION_ERROR', 'Unsupported message type');
  }
}

/** Which media purpose is acceptable for each message type. */
export function mediaPurposeForMessageType(type: MessageType): 'CHAT' | 'STICKER' | null {
  if (type === 'STICKER') return 'STICKER';
  if (type === 'IMAGE' || type === 'VIDEO' || type === 'AUDIO' || type === 'DOCUMENT') return 'CHAT';
  return null;
}

/** Which media kind matches a message type. */
export function mediaKindForMessageType(type: MessageType): 'IMAGE' | 'VIDEO' | 'AUDIO' | 'DOCUMENT' | 'STICKER' | null {
  switch (type) {
    case 'IMAGE':
      return 'IMAGE';
    case 'VIDEO':
      return 'VIDEO';
    case 'AUDIO':
      return 'AUDIO';
    case 'DOCUMENT':
      return 'DOCUMENT';
    case 'STICKER':
      return 'STICKER';
    default:
      return null;
  }
}

/* ------------------------------------------------------------------ */
/* Reactions                                                           */
/* ------------------------------------------------------------------ */

export const reactionEmojiSchema = z
  .string()
  .min(1)
  .max(16)
  .regex(/^[\p{Extended_Pictographic}\p{Emoji_Presentation}\u200d\uFE0F\u20E3]{1,16}$/u, 'Reaction must be a single emoji');

/* ------------------------------------------------------------------ */
/* Notes                                                               */
/* ------------------------------------------------------------------ */

export const noteItemInputSchema = z
  .object({
    type: z.enum(NOTE_ITEM_TYPES),
    text: z.string().max(LIMITS.NOTE_TEXT_MAX).optional(),
    media: mediaRefInputSchema.optional(),
  })
  .strict();

export const noteInputSchema = z
  .object({
    title: textField(0, LIMITS.NOTE_TITLE_MAX, 'Note title'),
    items: z.array(noteItemInputSchema).max(LIMITS.NOTE_ITEMS_MAX).default([]),
    isPinned: z.boolean().optional(),
  })
  .strict();

export type NoteInputParsed = z.infer<typeof noteInputSchema>;

export interface StoredNoteItem extends NoteItemInput {
  id: string;
  order: number;
  text?: string;
}

/** Validate note items and assign stable ids. */
export function normalizeNoteItems(items: NoteInputParsed['items']): Array<{ id: string; type: 'TEXT' | 'IMAGE' | 'AUDIO'; text?: string; media?: MediaRefInput }> {
  let textCharacters = 0;
  return items.map((item, index) => {
    if (item.type === 'TEXT') {
      const text = cleanText(item.text, 1, LIMITS.NOTE_TEXT_MAX, 'Note text');
      textCharacters += text.length;
      if (textCharacters > LIMITS.NOTE_TEXT_MAX * 2) {
        throw badRequest('VALIDATION_ERROR', 'This note is too long');
      }
      return { id: randomUUID(), type: 'TEXT' as const, text };
    }
    if (!item.media) {
      throw badRequest('VALIDATION_ERROR', `Item ${index + 1} needs an attachment`);
    }
    return { id: randomUUID(), type: item.type, media: item.media, ...(item.text ? { text: item.text } : {}) };
  });
}
