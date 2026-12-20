import { Router } from 'express';
import multer from 'multer';
import { MEDIA_PURPOSES, type MediaPurpose } from '@chat/shared';
import { z } from 'zod';
import { env } from '../config/env';
import { badRequest, notFound } from '../lib/errors';
import { asyncHandler, paramString } from '../lib/http';
import { rateLimit } from '../lib/rateLimit';
import { prisma } from '../lib/prisma';
import { getStorage, LocalStorageDriver } from '../lib/storage';
import { requireAuth, userIdOf } from '../middleware/auth';
import { serializeMedia, storeUpload, type UploadedFile } from '../services/media';
import { parseInput } from '../services/validation';

export const mediaRouter = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 110 * 1024 * 1024, files: 1, fields: 10 },
});

const optionalNumber = z.preprocess((value) => {
  if (typeof value === 'string' && value.trim() !== '') return Number(value);
  if (value === undefined || value === null || value === '') return undefined;
  return value;
}, z.number().optional());

const uploadMetaSchema = z.object({
  purpose: z.enum(MEDIA_PURPOSES),
  name: z.string().max(200).optional(),
  durationMs: optionalNumber.pipe(z.number().int().min(0).max(3_600_000).optional()),
  waveform: z.preprocess((value) => {
    if (typeof value === 'string' && value.trim() !== '') {
      try {
        return JSON.parse(value) as unknown;
      } catch {
        return value;
      }
    }
    return value;
  }, z.array(z.number().min(0).max(1)).max(240).optional()),
});

/** Upload a file. The "purpose" field decides which types and sizes are allowed. */
mediaRouter.post(
  '/',
  requireAuth,
  rateLimit({ name: 'media-upload', windowSeconds: 3600, max: 300, key: (req) => req.userId ?? 'anon' }),
  upload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) throw badRequest('VALIDATION_ERROR', 'Attach a file in the "file" field');
    const meta = parseInput(uploadMetaSchema, { ...req.query, ...req.body }, 'Invalid upload metadata');
    const file: UploadedFile = {
      buffer: req.file.buffer,
      mimetype: req.file.mimetype,
      originalname: req.file.originalname,
      size: req.file.size,
    };
    const media = await storeUpload(userIdOf(req), meta.purpose as MediaPurpose, file, {
      durationMs: meta.durationMs,
      waveform: meta.waveform,
      name: meta.name,
    });
    res.status(201).json({ media: serializeMedia(media) });
  }),
);

/** Resolve a media id to a short-lived signed URL. */
mediaRouter.get(
  '/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = parseInput(z.string().uuid(), paramString(req.params.id), 'Invalid media id');
    const media = await prisma.media.findUnique({ where: { id }, select: { id: true, key: true } });
    if (!media) throw notFound('Media not found');
    const url = await getStorage().signedUrl(media.key, env.MEDIA_URL_TTL_SECONDS);
    res.setHeader('Cache-Control', 'private, max-age=60');
    res.redirect(302, url);
  }),
);

/**
 * Local storage driver: serve files only with a valid, unexpired signature and
 * always with safe headers (no sniffing, no scripts, download-safe types).
 */
export async function serveLocalUpload(req: import('express').Request, res: import('express').Response, next: import('express').NextFunction): Promise<void> {
  try {
    const storage = getStorage();
    if (!(storage instanceof LocalStorageDriver)) {
      next(notFound('Not found'));
      return;
    }
    const key = paramString(req.params[0]);
    const exp = Number.parseInt(typeof req.query.exp === 'string' ? req.query.exp : '', 10);
    const sig = typeof req.query.sig === 'string' ? req.query.sig : '';
    if (!key || !Number.isFinite(exp) || !sig || !storage.verifySignedRequest(key, exp, sig)) {
      next(notFound('This media link is invalid or has expired'));
      return;
    }
    const media = await prisma.media.findUnique({ where: { key }, select: { mime: true, name: true } });
    if (!media) {
      next(notFound('Media not found'));
      return;
    }
    const filePath = storage.resolvePath(key);
    res.setHeader('Content-Type', media.mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('Cache-Control', 'private, max-age=300');
    const safeName = (media.name ?? 'file').replace(/[^\w.\- ]/g, '_');
    res.setHeader('Content-Disposition', `inline; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(media.name ?? 'file')}`);
    res.sendFile(filePath, (error) => {
      if (error) next(error);
    });
  } catch (error) {
    next(error);
  }
}
