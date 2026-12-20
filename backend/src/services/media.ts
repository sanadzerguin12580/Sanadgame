import { randomUUID } from 'crypto';
import path from 'path';
import { fromBuffer as detectFileType } from 'file-type';
import { imageSize } from 'image-size';
import type { Media } from '@prisma/client';
import {
  ALLOWED_AUDIO_MIMES,
  ALLOWED_DOCUMENT_MIMES,
  ALLOWED_IMAGE_MIMES,
  ALLOWED_STICKER_MIMES,
  ALLOWED_VIDEO_MIMES,
  BLOCKED_EXTENSIONS,
  LIMITS,
  type MediaDTO,
  type MediaKind,
  type MediaPurpose,
  type MediaRef,
} from '@chat/shared';
import { badRequest, AppError } from '../lib/errors';
import { logger } from '../lib/logger';
import { prisma } from '../lib/prisma';
import { getStorage } from '../lib/storage';

export interface UploadedFile {
  buffer: Buffer;
  mimetype: string;
  originalname: string;
  size: number;
}

const MIME_EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
  'video/3gpp': '3gp',
  'audio/mp4': 'm4a',
  'audio/m4a': 'm4a',
  'audio/aac': 'aac',
  'audio/mpeg': 'mp3',
  'audio/ogg': 'ogg',
  'audio/webm': 'weba',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/3gpp': '3gp',
  'application/pdf': 'pdf',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-excel': 'xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.ms-powerpoint': 'ppt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  'text/plain': 'txt',
  'text/csv': 'csv',
  'application/zip': 'zip',
  'application/rtf': 'rtf',
};

/** Text based document types cannot be identified by magic bytes. */
const TEXT_DOCUMENT_MIMES = new Set(['text/plain', 'text/csv', 'application/rtf', 'application/msword', 'application/vnd.ms-excel', 'application/vnd.ms-powerpoint']);

function includesMime(list: readonly string[], mime: string): boolean {
  return list.includes(mime);
}

function extensionOf(filename: string): string {
  return path.extname(filename || '').toLowerCase();
}

export function sanitizeFileName(filename: string): string {
  const base = path.basename(filename || 'file');
  // eslint-disable-next-line no-control-regex
  const cleaned = base.replace(/[\u0000-\u001F\u007F<>:"/\\|?*]/g, '_').trim();
  return cleaned.slice(0, 180) || 'file';
}

/** Max size and media kind allowed for a purpose + mime combination. */
export function classifyUpload(purpose: MediaPurpose, mime: string): { kind: MediaKind; maxBytes: number } {
  switch (purpose) {
    case 'AVATAR':
      if (includesMime(ALLOWED_IMAGE_MIMES, mime)) return { kind: 'AVATAR', maxBytes: LIMITS.MEDIA_AVATAR_MAX_BYTES };
      break;
    case 'STICKER':
      if (includesMime(ALLOWED_STICKER_MIMES, mime)) return { kind: 'STICKER', maxBytes: LIMITS.MEDIA_STICKER_MAX_BYTES };
      break;
    case 'STORY':
      if (includesMime(ALLOWED_IMAGE_MIMES, mime)) return { kind: 'IMAGE', maxBytes: LIMITS.MEDIA_IMAGE_MAX_BYTES };
      if (includesMime(ALLOWED_VIDEO_MIMES, mime)) return { kind: 'VIDEO', maxBytes: LIMITS.MEDIA_VIDEO_MAX_BYTES };
      break;
    case 'CHAT':
    case 'NOTE':
      if (includesMime(ALLOWED_IMAGE_MIMES, mime)) return { kind: 'IMAGE', maxBytes: LIMITS.MEDIA_IMAGE_MAX_BYTES };
      if (purpose === 'CHAT' && includesMime(ALLOWED_VIDEO_MIMES, mime)) return { kind: 'VIDEO', maxBytes: LIMITS.MEDIA_VIDEO_MAX_BYTES };
      if (includesMime(ALLOWED_AUDIO_MIMES, mime)) return { kind: 'AUDIO', maxBytes: LIMITS.MEDIA_AUDIO_MAX_BYTES };
      if (purpose === 'CHAT' && includesMime(ALLOWED_DOCUMENT_MIMES, mime)) return { kind: 'DOCUMENT', maxBytes: LIMITS.MEDIA_DOCUMENT_MAX_BYTES };
      break;
    default:
      break;
  }
  throw new AppError(400, 'UNSUPPORTED_MEDIA', 'This file type is not allowed here');
}

export interface ValidatedUpload {
  mime: string;
  kind: MediaKind;
  extension: string;
  name: string;
  width: number | null;
  height: number | null;
}

/**
 * Validate an upload: extension allow-list, magic-byte sniffing, purpose rules
 * and size limits. Executable and markup files are always rejected.
 */
export async function validateUpload(file: UploadedFile, purpose: MediaPurpose): Promise<ValidatedUpload> {
  if (!file.buffer || file.buffer.length === 0) {
    throw badRequest('VALIDATION_ERROR', 'The file is empty');
  }
  const originalName = sanitizeFileName(file.originalname);
  const extension = extensionOf(originalName);
  if ((BLOCKED_EXTENSIONS as readonly string[]).includes(extension)) {
    throw new AppError(400, 'UNSUPPORTED_MEDIA', 'This file type is not allowed');
  }

  const declaredMime = (file.mimetype || '').toLowerCase().split(';')[0]?.trim() ?? '';
  const sniffed = await detectFileType(file.buffer);
  let mime: string;
  let extensionFromMime: string;

  if (sniffed) {
    mime = sniffed.mime;
    extensionFromMime = sniffed.ext;
    if (declaredMime && declaredMime !== 'application/octet-stream' && declaredMime !== mime) {
      // Example: an .exe renamed to .jpg is sniffed as application/x-msdownload.
      if (!includesMime(ALLOWED_DOCUMENT_MIMES, mime)) {
        throw new AppError(400, 'UNSUPPORTED_MEDIA', 'The file content does not match its type');
      }
    }
  } else {
    // No magic bytes: only plain-text style documents are acceptable.
    if (TEXT_DOCUMENT_MIMES.has(declaredMime) && includesMime(ALLOWED_DOCUMENT_MIMES, declaredMime)) {
      mime = declaredMime;
      extensionFromMime = MIME_EXTENSIONS[mime] ?? 'txt';
    } else {
      throw new AppError(400, 'UNSUPPORTED_MEDIA', 'The file content is not a supported image, video, audio or document');
    }
  }

  if (mime === 'image/svg+xml' || mime === 'text/html' || mime === 'application/x-msdownload' || mime === 'application/x-executable') {
    throw new AppError(400, 'UNSUPPORTED_MEDIA', 'This file type is not allowed');
  }

  const { kind, maxBytes } = classifyUpload(purpose, mime);
  if (file.buffer.length > maxBytes) {
    throw new AppError(413, 'UPLOAD_TOO_LARGE', `The file is too large. Maximum size is ${Math.round(maxBytes / (1024 * 1024))} MB`);
  }

  let width: number | null = null;
  let height: number | null = null;
  if (kind === 'IMAGE' || kind === 'AVATAR' || kind === 'STICKER') {
    try {
      const dimensions = imageSize(file.buffer);
      if (dimensions.width && dimensions.height) {
        width = dimensions.width;
        height = dimensions.height;
      }
    } catch {
      logger.debug('Could not read image dimensions');
    }
  }

  return { mime, kind, extension: extensionFromMime || MIME_EXTENSIONS[mime] || 'bin', name: originalName, width, height };
}

/** Store a validated file in object storage and create the Media row. */
export async function storeUpload(
  ownerId: string,
  purpose: MediaPurpose,
  file: UploadedFile,
  extras: { durationMs?: number; waveform?: number[]; name?: string } = {},
): Promise<Media> {
  const validated = await validateUpload(file, purpose);
  const now = new Date();
  const key = `${purpose.toLowerCase()}/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}/${randomUUID()}.${validated.extension}`;
  const storage = getStorage();
  await storage.put(key, file.buffer, validated.mime);
  try {
    return await prisma.media.create({
      data: {
        ownerId,
        purpose,
        kind: validated.kind,
        key,
        mime: validated.mime,
        size: file.buffer.length,
        name: extras.name ?? validated.name,
        width: validated.width,
        height: validated.height,
        durationMs: extras.durationMs ?? null,
        waveform: extras.waveform ?? undefined,
      },
    });
  } catch (error) {
    await storage.delete(key).catch(() => undefined);
    throw error;
  }
}

export function serializeMedia(media: Media): MediaDTO {
  const waveform = Array.isArray(media.waveform) ? (media.waveform as number[]).filter((value) => typeof value === 'number') : null;
  return {
    id: media.id,
    mime: media.mime,
    size: media.size,
    kind: media.kind,
    purpose: media.purpose,
    name: media.name,
    width: media.width,
    height: media.height,
    durationMs: media.durationMs,
    waveform,
    createdAt: media.createdAt.toISOString(),
  };
}

export function toMediaRef(media: Media, extras: { durationMs?: number; waveform?: number[]; name?: string } = {}): MediaRef {
  const waveform = extras.waveform ?? (Array.isArray(media.waveform) ? (media.waveform as number[]) : undefined);
  return {
    mediaId: media.id,
    mime: media.mime,
    size: media.size,
    kind: media.kind,
    ...(extras.name ?? media.name ? { name: extras.name ?? media.name ?? undefined } : {}),
    ...(media.width ? { width: media.width } : {}),
    ...(media.height ? { height: media.height } : {}),
    ...(extras.durationMs !== undefined ? { durationMs: extras.durationMs } : media.durationMs !== null ? { durationMs: media.durationMs } : {}),
    ...(waveform && waveform.length > 0 ? { waveform } : {}),
  };
}
