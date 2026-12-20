/** Shared constants used by the backend and the mobile app. */

export const LIMITS = {
  MESSAGE_TEXT_MAX: 4096,
  CAPTION_MAX: 1024,
  EDIT_WINDOW_MS: 15 * 60 * 1000,
  STORY_TTL_MS: 24 * 60 * 60 * 1000,
  STORY_VIDEO_MAX_MS: 30 * 1000,
  STORY_TEXT_MAX: 700,
  NAME_MAX: 60,
  BIO_MAX: 140,
  GROUP_NAME_MAX: 80,
  NOTE_TITLE_MAX: 120,
  NOTE_ITEMS_MAX: 50,
  NOTE_TEXT_MAX: 20_000,
  VOICE_NOTE_MAX_MS: 5 * 60 * 1000,
  OTP_LENGTH: 6,
  OTP_TTL_SECONDS: 300,
  OTP_RESEND_SECONDS: 60,
  OTP_MAX_ATTEMPTS: 5,
  OTP_MAX_REQUESTS_PER_HOUR: 10,
  PAGE_SIZE: 30,
  MAX_PAGE_SIZE: 100,
  MESSAGE_PAGE_SIZE: 40,
  MEDIA_IMAGE_MAX_BYTES: 15 * 1024 * 1024,
  MEDIA_VIDEO_MAX_BYTES: 100 * 1024 * 1024,
  MEDIA_AUDIO_MAX_BYTES: 20 * 1024 * 1024,
  MEDIA_DOCUMENT_MAX_BYTES: 50 * 1024 * 1024,
  MEDIA_STICKER_MAX_BYTES: 2 * 1024 * 1024,
  MEDIA_AVATAR_MAX_BYTES: 5 * 1024 * 1024,
  FCM_TOKEN_MAX: 4096,
  CALL_RING_TIMEOUT_MS: 45 * 1000,
} as const;

export const DEFAULT_COUNTRY_CODE = '+213';

export const ALLOWED_IMAGE_MIMES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const;
export const ALLOWED_STICKER_MIMES = ['image/png', 'image/webp'] as const;
export const ALLOWED_VIDEO_MIMES = ['video/mp4', 'video/quicktime', 'video/webm', 'video/3gpp'] as const;
export const ALLOWED_AUDIO_MIMES = [
  'audio/mp4',
  'audio/m4a',
  'audio/aac',
  'audio/mpeg',
  'audio/ogg',
  'audio/webm',
  'audio/wav',
  'audio/x-wav',
  'audio/3gpp',
] as const;
export const ALLOWED_DOCUMENT_MIMES = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain',
  'text/csv',
  'application/zip',
  'application/rtf',
] as const;

/** Extensions that must never be accepted, even if a mime type claims otherwise. */
export const BLOCKED_EXTENSIONS = [
  '.exe', '.bat', '.cmd', '.com', '.msi', '.scr', '.ps1', '.sh', '.bash', '.vbs', '.vbe', '.js', '.mjs', '.cjs',
  '.jar', '.apk', '.aab', '.ipa', '.dll', '.so', '.dylib', '.bin', '.elf', '.php', '.py', '.pl', '.rb', '.html',
  '.htm', '.svg', '.swf', '.lnk', '.reg', '.hta', '.xhtml', '.app', '.deb', '.rpm', '.dmg', '.pkg', '.class',
] as const;

export const MEDIA_PURPOSES = ['CHAT', 'AVATAR', 'STORY', 'STICKER', 'NOTE'] as const;
export type MediaPurpose = (typeof MEDIA_PURPOSES)[number];

export const CHAT_PAGE_SIZE = 30;
export const GIF_DEFAULT_LIMIT = 24;
