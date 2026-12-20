import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, paramString, stringQuery } from '../lib/http';
import { requireAuth, userIdOf } from '../middleware/auth';
import { createNote, deleteNote, getNote, listNotes, shareNote, updateNote } from '../services/notes';
import { noteInputSchema, noteItemInputSchema, parseInput, textField } from '../services/validation';
import { LIMITS } from '@chat/shared';

export const notesRouter = Router();
notesRouter.use(requireAuth);

const idSchema = z.string().uuid('Invalid id');
const createNoteSchema = noteInputSchema.extend({ title: textField(0, LIMITS.NOTE_TITLE_MAX, 'Note title').default('') });
const updateNoteSchema = z
  .object({
    title: textField(0, LIMITS.NOTE_TITLE_MAX, 'Note title').optional(),
    items: z.array(noteItemInputSchema).max(LIMITS.NOTE_ITEMS_MAX).optional(),
    isPinned: z.boolean().optional(),
  })
  .strict();

notesRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const notes = await listNotes(userIdOf(req), stringQuery(req.query.q).slice(0, 100));
    res.json({ notes });
  }),
);

notesRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const body = parseInput(createNoteSchema, req.body);
    const note = await createNote(userIdOf(req), body);
    res.status(201).json({ note });
  }),
);

notesRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const noteId = parseInput(idSchema, paramString(req.params.id), 'Invalid note id');
    const note = await getNote(userIdOf(req), noteId);
    res.json({ note });
  }),
);

notesRouter.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const noteId = parseInput(idSchema, paramString(req.params.id), 'Invalid note id');
    const body = parseInput(updateNoteSchema, req.body);
    const note = await updateNote(userIdOf(req), noteId, body);
    res.json({ note });
  }),
);

notesRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const noteId = parseInput(idSchema, paramString(req.params.id), 'Invalid note id');
    await deleteNote(userIdOf(req), noteId);
    res.json({ ok: true });
  }),
);

notesRouter.post(
  '/:id/share',
  asyncHandler(async (req, res) => {
    const noteId = parseInput(idSchema, paramString(req.params.id), 'Invalid note id');
    const body = parseInput(z.object({ chatId: idSchema }).strict(), req.body);
    await shareNote(userIdOf(req), noteId, body.chatId);
    res.json({ ok: true });
  }),
);
