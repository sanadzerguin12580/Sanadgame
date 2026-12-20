import { Router } from 'express';
import { GIF_DEFAULT_LIMIT } from '@chat/shared';
import { z } from 'zod';
import { searchGifs } from '../lib/gif';
import { asyncHandler, intQuery, paramString, stringQuery } from '../lib/http';
import { rateLimit } from '../lib/rateLimit';
import { requireAuth, userIdOf } from '../middleware/auth';
import {
  addCustomSticker,
  createStickerPack,
  deleteCustomSticker,
  listStickerPacks,
  setStickerFavorite,
} from '../services/stickers';
import { parseInput } from '../services/validation';

export const stickersRouter = Router();
stickersRouter.use(requireAuth);

const idSchema = z.string().uuid('Invalid id');

stickersRouter.get(
  '/packs',
  asyncHandler(async (req, res) => {
    const packs = await listStickerPacks(userIdOf(req));
    res.json({ packs });
  }),
);

stickersRouter.post(
  '/packs',
  asyncHandler(async (req, res) => {
    const body = parseInput(z.object({ name: z.string() }).strict(), req.body);
    const pack = await createStickerPack(userIdOf(req), body.name);
    res.status(201).json({ pack });
  }),
);

const addStickerSchema = z
  .object({
    packId: idSchema,
    mediaId: idSchema,
    emoji: z.string().max(16).optional(),
    name: z.string().max(60).optional(),
    tags: z.array(z.string().max(24)).max(10).optional(),
  })
  .strict();

stickersRouter.post(
  '/stickers',
  asyncHandler(async (req, res) => {
    const body = parseInput(addStickerSchema, req.body);
    const sticker = await addCustomSticker(userIdOf(req), body);
    res.status(201).json({ sticker });
  }),
);

stickersRouter.delete(
  '/stickers/:id',
  asyncHandler(async (req, res) => {
    const stickerId = parseInput(idSchema, paramString(req.params.id), 'Invalid sticker id');
    await deleteCustomSticker(userIdOf(req), stickerId);
    res.json({ ok: true });
  }),
);

stickersRouter.post(
  '/stickers/:id/favorite',
  asyncHandler(async (req, res) => {
    const stickerId = parseInput(idSchema, paramString(req.params.id), 'Invalid sticker id');
    const sticker = await setStickerFavorite(userIdOf(req), stickerId, true);
    res.json({ sticker });
  }),
);

stickersRouter.delete(
  '/stickers/:id/favorite',
  asyncHandler(async (req, res) => {
    const stickerId = parseInput(idSchema, paramString(req.params.id), 'Invalid sticker id');
    const sticker = await setStickerFavorite(userIdOf(req), stickerId, false);
    res.json({ sticker });
  }),
);

/* ------------------------------------------------------------------ */
/* GIF search (Tenor / GIPHY abstraction)                              */
/* ------------------------------------------------------------------ */

export const gifsRouter = Router();
gifsRouter.use(requireAuth);

gifsRouter.get(
  '/search',
  rateLimit({ name: 'gif-search', windowSeconds: 60, max: 60, key: (req) => req.userId ?? 'anon' }),
  asyncHandler(async (req, res) => {
    const q = stringQuery(req.query.q).slice(0, 80);
    const limit = intQuery(req.query.limit, GIF_DEFAULT_LIMIT, 1, 50);
    const pos = stringQuery(req.query.pos) || null;
    const result = await searchGifs(q, limit, pos);
    res.json(result);
  }),
);

