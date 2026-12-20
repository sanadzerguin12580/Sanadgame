import { Router } from 'express';
import { LIMITS, STORY_PRIVACIES, STORY_TYPES } from '@chat/shared';
import { z } from 'zod';
import { asyncHandler, paramString } from '../lib/http';
import { rateLimit } from '../lib/rateLimit';
import { requireAuth, userIdOf } from '../middleware/auth';
import {
  createStory,
  deleteStory,
  listStoryViewers,
  replyToStory,
  storyFeed,
  viewStory,
} from '../services/stories';
import { parseInput } from '../services/validation';

export const storiesRouter = Router();
storiesRouter.use(requireAuth);

const idSchema = z.string().uuid('Invalid id');

const createStorySchema = z
  .object({
    type: z.enum(STORY_TYPES),
    text: z.string().max(LIMITS.STORY_TEXT_MAX * 2).optional(),
    caption: z.string().max(LIMITS.CAPTION_MAX * 2).optional(),
    mediaId: idSchema.optional(),
    backgroundColor: z.string().max(16).optional(),
    fontFamily: z.string().max(16).optional(),
    privacy: z.enum(STORY_PRIVACIES),
    selectedUserIds: z.array(idSchema).max(500).optional(),
  })
  .strict();

storiesRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const groups = await storyFeed(userIdOf(req));
    res.json({ groups });
  }),
);

storiesRouter.post(
  '/',
  rateLimit({ name: 'story-create', windowSeconds: 3600, max: 60, key: (req) => req.userId ?? 'anon' }),
  asyncHandler(async (req, res) => {
    const body = parseInput(createStorySchema, req.body);
    const story = await createStory(userIdOf(req), body);
    res.status(201).json({ story });
  }),
);

storiesRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const storyId = parseInput(idSchema, paramString(req.params.id), 'Invalid story id');
    await deleteStory(userIdOf(req), storyId);
    res.json({ ok: true });
  }),
);

storiesRouter.post(
  '/:id/view',
  asyncHandler(async (req, res) => {
    const storyId = parseInput(idSchema, paramString(req.params.id), 'Invalid story id');
    const result = await viewStory(userIdOf(req), storyId);
    res.json(result);
  }),
);

storiesRouter.get(
  '/:id/viewers',
  asyncHandler(async (req, res) => {
    const storyId = parseInput(idSchema, paramString(req.params.id), 'Invalid story id');
    const viewers = await listStoryViewers(userIdOf(req), storyId);
    res.json({ viewers });
  }),
);

storiesRouter.post(
  '/:id/reply',
  asyncHandler(async (req, res) => {
    const storyId = parseInput(idSchema, paramString(req.params.id), 'Invalid story id');
    const body = parseInput(z.object({ text: z.string().max(20_000) }).strict(), req.body);
    await replyToStory(userIdOf(req), storyId, body.text);
    res.json({ ok: true });
  }),
);
