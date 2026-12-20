import type { Media, Note } from '@prisma/client';
import { LIMITS, type MediaKind, type MediaRef, type MessagePayload, type MessageType, type NoteDTO, type NoteItemDTO, type NoteItemType } from '@chat/shared';
import { encryptJson, decryptJson } from '../lib/crypto';
import { badRequest, forbidden, notFound } from '../lib/errors';
import { prisma } from '../lib/prisma';
import { emitToUsers } from '../realtime/bus';
import { requireActiveMembership } from './access';
import { sendMessageAndBroadcast } from './messages';
import { toMediaRef } from './media';
import { normalizeNoteItems, parseInput, type NoteInputParsed } from './validation';

interface StoredNoteItem {
  id: string;
  type: NoteItemType;
  text?: string;
  media?: MediaRef;
}

interface NoteContent {
  title: string;
  items: StoredNoteItem[];
}

function decryptNote(note: Pick<Note, 'ciphertext'>): NoteContent {
  try {
    const content = decryptJson<NoteContent>(note.ciphertext);
    if (content && typeof content === 'object' && Array.isArray(content.items)) {
      return { title: typeof content.title === 'string' ? content.title : '', items: content.items };
    }
  } catch {
    // fall through to empty note
  }
  return { title: '', items: [] };
}

function serializeNote(note: Note): NoteDTO {
  const content = decryptNote(note);
  const items: NoteItemDTO[] = content.items.map((item, index) => ({
    id: item.id,
    type: item.type,
    text: item.text ?? null,
    media: item.media ?? null,
    order: index,
  }));
  return {
    id: note.id,
    userId: note.userId,
    title: content.title,
    items,
    isPinned: note.isPinned,
    createdAt: note.createdAt.toISOString(),
    updatedAt: note.updatedAt.toISOString(),
  };
}

function validateItemText(item: { text?: string }, label: string): string | undefined {
  if (item.text === undefined) return undefined;
  const cleaned = item.text.replace(/\r\n/g, '\n').trim();
  if (cleaned.length === 0) return undefined;
  if (cleaned.length > LIMITS.NOTE_TEXT_MAX) throw badRequest('VALIDATION_ERROR', `${label} is too long`);
  return cleaned;
}

/** Validate note input, canonicalize attachments and build the encrypted payload. */
async function buildContent(userId: string, input: NoteInputParsed): Promise<NoteContent> {
  const normalized = normalizeNoteItems(input.items);
  const items: StoredNoteItem[] = [];
  for (const item of normalized) {
    if (item.type === 'TEXT') {
      items.push({ id: item.id, type: 'TEXT', text: item.text });
      continue;
    }
    if (!item.media) throw badRequest('VALIDATION_ERROR', 'Attachment is missing');
    const media = await prisma.media.findUnique({ where: { id: item.media.mediaId } });
    if (!media || media.ownerId !== userId || media.purpose !== 'NOTE') {
      throw badRequest('VALIDATION_ERROR', 'Note attachment not found. Upload it again.');
    }
    const expectedKind = item.type === 'IMAGE' ? 'IMAGE' : 'AUDIO';
    if (media.kind !== expectedKind) throw badRequest('VALIDATION_ERROR', 'The attachment does not match the note item type');
    items.push({
      id: item.id,
      type: item.type,
      ...(item.text ? { text: validateItemText({ text: item.text }, 'Text') } : {}),
      media: toMediaRef(media, { durationMs: item.media.durationMs, waveform: item.media.waveform, name: item.media.name }),
    });
  }
  return { title: input.title, items };
}

export async function listNotes(userId: string, query: string): Promise<NoteDTO[]> {
  const notes = await prisma.note.findMany({
    where: { userId, deletedAt: null },
    orderBy: [{ isPinned: 'desc' }, { updatedAt: 'desc' }],
    take: 500,
  });
  const needle = query.trim().toLowerCase();
  const dtos = notes.map(serializeNote);
  if (needle.length === 0) return dtos;
  return dtos.filter((note) => {
    if (note.title.toLowerCase().includes(needle)) return true;
    return note.items.some((item) => (item.text ?? '').toLowerCase().includes(needle));
  });
}

export async function getNote(userId: string, noteId: string): Promise<NoteDTO> {
  const note = await prisma.note.findFirst({ where: { id: noteId, userId, deletedAt: null } });
  if (!note) throw notFound('Note not found');
  return serializeNote(note);
}

export async function createNote(userId: string, input: NoteInputParsed): Promise<NoteDTO> {
  const content = await buildContent(userId, input);
  const note = await prisma.note.create({
    data: { userId, ciphertext: encryptJson(content), isPinned: input.isPinned ?? false },
  });
  emitToUsers([userId], 'note:changed', { userId });
  return serializeNote(note);
}

export async function updateNote(userId: string, noteId: string, input: Partial<NoteInputParsed>): Promise<NoteDTO> {
  const existing = await prisma.note.findFirst({ where: { id: noteId, userId, deletedAt: null } });
  if (!existing) throw notFound('Note not found');
  const current = decryptNote(existing);
  const next: NoteInputParsed = {
    title: input.title !== undefined ? input.title : current.title,
    items: input.items !== undefined ? input.items : current.items.map((item) => ({ type: item.type, ...(item.text !== undefined ? { text: item.text } : {}), ...(item.media ? { media: item.media } : {}) })),
    isPinned: input.isPinned !== undefined ? input.isPinned : existing.isPinned,
  };
  const content = await buildContent(userId, next);
  const note = await prisma.note.update({
    where: { id: existing.id },
    data: { ciphertext: encryptJson(content), isPinned: next.isPinned ?? false },
  });
  emitToUsers([userId], 'note:changed', { userId });
  return serializeNote(note);
}

export async function deleteNote(userId: string, noteId: string): Promise<void> {
  const existing = await prisma.note.findFirst({ where: { id: noteId, userId, deletedAt: null } });
  if (!existing) throw notFound('Note not found');
  await prisma.note.update({ where: { id: existing.id }, data: { deletedAt: new Date(), isPinned: false } });
  emitToUsers([userId], 'note:changed', { userId });
}

/** Send the content of a note into a chat as one or more messages. */
export async function shareNote(userId: string, noteId: string, chatId: string): Promise<void> {
  const note = await prisma.note.findFirst({ where: { id: noteId, userId, deletedAt: null } });
  if (!note) throw notFound('Note not found');
  await requireActiveMembership(chatId, userId);
  const content = decryptNote(note);

  const messages: Array<{ type: MessageType; payload: MessagePayload }> = [];
  let titleSent = false;
  if (content.title.trim().length > 0) {
    messages.push({ type: 'TEXT', payload: { text: content.title.trim().slice(0, LIMITS.MESSAGE_TEXT_MAX) } });
    titleSent = true;
  }
  for (const item of content.items) {
    if (item.type === 'TEXT' && item.text) {
      messages.push({ type: 'TEXT', payload: { text: item.text.slice(0, LIMITS.MESSAGE_TEXT_MAX) } });
    } else if (item.type === 'IMAGE' && item.media) {
      const caption = titleSent ? undefined : content.title.trim();
      messages.push({ type: 'IMAGE', payload: { media: canonicalNoteMedia(item.media, 'IMAGE'), ...(caption ? { text: caption.slice(0, LIMITS.CAPTION_MAX) } : {}) } });
      titleSent = true;
    } else if (item.type === 'AUDIO' && item.media) {
      messages.push({ type: 'AUDIO', payload: { media: canonicalNoteMedia(item.media, 'AUDIO') } });
    }
  }
  if (messages.length === 0) throw badRequest('VALIDATION_ERROR', 'This note is empty');

  for (let index = 0; index < messages.length; index += 1) {
    const message = messages[index];
    if (!message) continue;
    await sendMessageAndBroadcast(userId, {
      chatId,
      clientId: `note-${noteId.slice(0, 8)}-${Date.now().toString(36)}-${index}-${Math.random().toString(36).slice(2, 10)}`,
      type: message.type,
      payload: message.payload,
    });
  }
}

function canonicalNoteMedia(media: MediaRef, kind: MediaKind): MediaRef {
  // The media was validated when the note was saved; make sure the kind is consistent.
  if (media.kind !== kind && !(kind === 'IMAGE' && media.kind === 'IMAGE')) {
    throw badRequest('VALIDATION_ERROR', 'Note attachment type changed. Edit the note and save it again.');
  }
  return media;
}

export type { Media };
