import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, paramString, stringQuery } from '../lib/http';
import { requireAuth, userIdOf } from '../middleware/auth';
import {
  deleteMessage,
  editMessage,
  forwardMessages,
  listStarred,
  reactToMessage,
  removeReaction,
  setStarred,
} from '../services/messages';
import { parseInput } from '../services/validation';

export const messagesRouter = Router();
messagesRouter.use(requireAuth);

const idSchema = z.string().uuid('Invalid id');

messagesRouter.get(
  '/starred',
  asyncHandler(async (req, res) => {
    const messages = await listStarred(userIdOf(req));
    res.json({ messages });
  }),
);

messagesRouter.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const messageId = parseInput(idSchema, paramString(req.params.id), 'Invalid message id');
    const body = parseInput(z.object({ text: z.string().max(20_000) }).strict(), req.body);
    const message = await editMessage(userIdOf(req), messageId, body.text);
    res.json({ message });
  }),
);

messagesRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const messageId = parseInput(idSchema, paramString(req.params.id), 'Invalid message id');
    const scope = stringQuery(req.query.scope) === 'everyone' ? 'everyone' : 'me';
    const result = await deleteMessage(userIdOf(req), messageId, scope);
    res.json({ ok: true, ...result });
  }),
);

messagesRouter.post(
  '/:id/reactions',
  asyncHandler(async (req, res) => {
    const messageId = parseInput(idSchema, paramString(req.params.id), 'Invalid message id');
    const body = parseInput(z.object({ emoji: z.string() }).strict(), req.body);
    const reactions = await reactToMessage(userIdOf(req), messageId, body.emoji);
    res.json({ reactions });
  }),
);

messagesRouter.delete(
  '/:id/reactions',
  asyncHandler(async (req, res) => {
    const messageId = parseInput(idSchema, paramString(req.params.id), 'Invalid message id');
    const reactions = await removeReaction(userIdOf(req), messageId);
    res.json({ reactions });
  }),
);

messagesRouter.post(
  '/:id/star',
  asyncHandler(async (req, res) => {
    const messageId = parseInput(idSchema, paramString(req.params.id), 'Invalid message id');
    await setStarred(userIdOf(req), messageId, true);
    res.json({ ok: true });
  }),
);

messagesRouter.delete(
  '/:id/star',
  asyncHandler(async (req, res) => {
    const messageId = parseInput(idSchema, paramString(req.params.id), 'Invalid message id');
    await setStarred(userIdOf(req), messageId, false);
    res.json({ ok: true });
  }),
);

messagesRouter.post(
  '/forward',
  asyncHandler(async (req, res) => {
    const body = parseInput(
      z.object({ messageIds: z.array(idSchema).min(1).max(20), chatIds: z.array(idSchema).min(1).max(10) }).strict(),
      req.body,
    );
    const messages = await forwardMessages(userIdOf(req), body.messageIds, body.chatIds);
    res.status(201).json({ messages });
  }),
);
