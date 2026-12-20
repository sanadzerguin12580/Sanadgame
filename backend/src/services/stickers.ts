import type { Media, Prisma, Sticker, StickerPack } from '@prisma/client';
import { LIMITS, type StickerDTO, type StickerPackDTO, type StickerPayload } from '@chat/shared';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors';
import { prisma } from '../lib/prisma';
import { toMediaRef } from './media';
import { textField, parseInput } from './validation';

export type StickerWithRelations = Sticker & {
  media: Media | null;
  userStickers?: Array<{ isFavorite: boolean; lastUsedAt: Date | null }>;
};

export type PackWithStickers = StickerPack & { stickers: StickerWithRelations[] };

/** Build the payload stored inside a STICKER message. */
export function buildStickerPayload(sticker: Sticker & { media: Media | null }): StickerPayload {
  return {
    stickerId: sticker.id,
    ...(sticker.name ? { name: sticker.name } : {}),
    ...(sticker.emoji ? { emoji: sticker.emoji } : {}),
    ...(sticker.media ? { media: toMediaRef(sticker.media) } : {}),
    ...(sticker.builtinEmoji ? { builtinEmoji: sticker.builtinEmoji } : {}),
  };
}

export function serializeSticker(sticker: StickerWithRelations): StickerDTO {
  const userSticker = sticker.userStickers?.[0];
  return {
    id: sticker.id,
    packId: sticker.packId,
    name: sticker.name,
    emoji: sticker.emoji,
    tags: sticker.tags,
    media: sticker.media ? toMediaRef(sticker.media) : null,
    builtinEmoji: sticker.builtinEmoji,
    isFavorite: userSticker?.isFavorite ?? false,
    isRecent: userSticker?.lastUsedAt !== null && userSticker?.lastUsedAt !== undefined,
    createdById: sticker.createdById,
    createdAt: sticker.createdAt.toISOString(),
  };
}

/** Packs visible to a user: system packs plus packs the user created. */
export async function listStickerPacks(userId: string): Promise<StickerPackDTO[]> {
  const packs = await prisma.stickerPack.findMany({
    where: { OR: [{ isSystem: true }, { creatorId: userId }] },
    include: {
      stickers: {
        orderBy: { createdAt: 'asc' },
        include: { media: true, userStickers: { where: { userId } } },
      },
    },
    orderBy: [{ isSystem: 'desc' }, { createdAt: 'asc' }],
  });
  return packs.map((pack) => ({
    id: pack.id,
    name: pack.name,
    isSystem: pack.isSystem,
    isOwn: !pack.isSystem && pack.creatorId === userId,
    creatorId: pack.creatorId,
    createdAt: pack.createdAt.toISOString(),
    stickers: pack.stickers.map(serializeSticker),
  }));
}

export async function createStickerPack(userId: string, rawName: unknown): Promise<StickerPackDTO> {
  const name = textField(1, 50, 'Pack name').parse(rawName);
  const existing = await prisma.stickerPack.count({ where: { creatorId: userId } });
  if (existing >= 20) throw conflict('You can create at most 20 sticker packs');
  const pack = await prisma.stickerPack.create({ data: { name, creatorId: userId, isSystem: false } });
  return { id: pack.id, name: pack.name, isSystem: false, isOwn: true, creatorId: userId, createdAt: pack.createdAt.toISOString(), stickers: [] };
}

export interface AddStickerInput {
  packId: string;
  mediaId: string;
  emoji?: string;
  name?: string;
  tags?: string[];
}

export async function addCustomSticker(userId: string, input: AddStickerInput): Promise<StickerDTO> {
  const pack = await prisma.stickerPack.findUnique({ where: { id: input.packId } });
  if (!pack) throw notFound('Sticker pack not found');
  if (pack.isSystem || pack.creatorId !== userId) throw forbidden('You can only add stickers to your own packs');

  const media = await prisma.media.findUnique({ where: { id: input.mediaId } });
  if (!media || media.ownerId !== userId) throw badRequest('VALIDATION_ERROR', 'Sticker image not found. Upload it again.');
  if (media.purpose !== 'STICKER' || media.kind !== 'STICKER') {
    throw badRequest('VALIDATION_ERROR', 'Upload the image with purpose "sticker" (PNG or WebP, max 2 MB)');
  }
  const count = await prisma.sticker.count({ where: { packId: pack.id } });
  if (count >= 120) throw conflict('This pack is full');

  const sticker = await prisma.sticker.create({
    data: {
      packId: pack.id,
      mediaId: media.id,
      createdById: userId,
      emoji: input.emoji ? parseInput(textField(1, 16, 'Emoji'), input.emoji) : null,
      name: input.name ? parseInput(textField(1, 60, 'Sticker name'), input.name) : null,
      tags: (input.tags ?? []).slice(0, 10).map((tag) => tag.trim().toLowerCase()).filter((tag) => tag.length > 0),
    },
    include: { media: true, userStickers: { where: { userId } } },
  });
  return serializeSticker(sticker);
}

export async function deleteCustomSticker(userId: string, stickerId: string): Promise<void> {
  const sticker = await prisma.sticker.findUnique({ where: { id: stickerId }, include: { pack: true, media: true } });
  if (!sticker) throw notFound('Sticker not found');
  if (sticker.pack.isSystem || sticker.pack.creatorId !== userId) throw forbidden('You can only delete stickers from your own packs');
  await prisma.sticker.delete({ where: { id: sticker.id } });
  if (sticker.media && sticker.media.purpose === 'STICKER') {
    await prisma.media.delete({ where: { id: sticker.media.id } }).catch(() => undefined);
  }
}

/** Remember that a user sent a sticker (drives the "recent" row). */
export async function recordStickerUse(userId: string, stickerId: string): Promise<void> {
  const sticker = await prisma.sticker.findUnique({ where: { id: stickerId }, select: { id: true } });
  if (!sticker) return;
  await prisma.userSticker.upsert({
    where: { userId_stickerId: { userId, stickerId } },
    create: { userId, stickerId, useCount: 1, lastUsedAt: new Date() },
    update: { useCount: { increment: 1 }, lastUsedAt: new Date() },
  });
}

export async function setStickerFavorite(userId: string, stickerId: string, favorite: boolean): Promise<StickerDTO> {
  const sticker = await prisma.sticker.findUnique({ where: { id: stickerId }, include: { media: true } });
  if (!sticker) throw notFound('Sticker not found');
  await prisma.userSticker.upsert({
    where: { userId_stickerId: { userId, stickerId } },
    create: { userId, stickerId, isFavorite: favorite },
    update: { isFavorite: favorite },
  });
  const updated = await prisma.sticker.findUniqueOrThrow({
    where: { id: stickerId },
    include: { media: true, userStickers: { where: { userId } } },
  });
  return serializeSticker(updated);
}

/** Look up a sticker for validation before sending it as a message. */
export async function findStickerForSend(stickerId: string): Promise<StickerWithRelations | null> {
  return prisma.sticker.findUnique({ where: { id: stickerId }, include: { media: true } });
}

export const STICKER_LIMITS = {
  MAX_PACKS_PER_USER: 20,
  MAX_STICKERS_PER_PACK: 120,
  MAX_STICKER_BYTES: LIMITS.MEDIA_STICKER_MAX_BYTES,
} as const;

export type StickerCreateData = Prisma.StickerUncheckedCreateInput;
