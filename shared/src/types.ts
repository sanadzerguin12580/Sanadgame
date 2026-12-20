import type { MediaPurpose } from './constants';

/* ------------------------------------------------------------------ */
/* Enums (stored as strings in the database)                           */
/* ------------------------------------------------------------------ */

export const CHAT_TYPES = ['PRIVATE', 'GROUP'] as const;
export type ChatType = (typeof CHAT_TYPES)[number];

export const MEMBER_ROLES = ['MEMBER', 'ADMIN'] as const;
export type MemberRole = (typeof MEMBER_ROLES)[number];

export const MESSAGE_TYPES = ['TEXT', 'IMAGE', 'VIDEO', 'AUDIO', 'DOCUMENT', 'LOCATION', 'CONTACT', 'STICKER'] as const;
export type MessageType = (typeof MESSAGE_TYPES)[number];

export const LAST_SEEN_PRIVACIES = ['EVERYBODY', 'CONTACTS', 'NOBODY'] as const;
export type LastSeenPrivacy = (typeof LAST_SEEN_PRIVACIES)[number];

export const STORY_PRIVACIES = ['ALL_CONTACTS', 'SELECTED', 'ONLY_ME'] as const;
export type StoryPrivacy = (typeof STORY_PRIVACIES)[number];

export const STORY_TYPES = ['IMAGE', 'VIDEO', 'TEXT'] as const;
export type StoryType = (typeof STORY_TYPES)[number];

export const CALL_TYPES = ['VOICE', 'VIDEO'] as const;
export type CallType = (typeof CALL_TYPES)[number];

export const CALL_STATUSES = ['RINGING', 'ANSWERED', 'MISSED', 'DECLINED', 'ENDED', 'CANCELLED', 'FAILED'] as const;
export type CallStatus = (typeof CALL_STATUSES)[number];

export const THEME_PREFERENCES = ['system', 'light', 'dark'] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];

export const LANGUAGES = ['ar', 'en', 'fr'] as const;
export type LanguageCode = (typeof LANGUAGES)[number];

export const NOTIFICATION_LEVELS = ['ALL', 'MENTIONS', 'NONE'] as const;
export type NotificationLevel = (typeof NOTIFICATION_LEVELS)[number];

export const NOTE_ITEM_TYPES = ['TEXT', 'IMAGE', 'AUDIO'] as const;
export type NoteItemType = (typeof NOTE_ITEM_TYPES)[number];

export const MEDIA_KINDS = ['IMAGE', 'VIDEO', 'AUDIO', 'DOCUMENT', 'STICKER', 'AVATAR'] as const;
export type MediaKind = (typeof MEDIA_KINDS)[number];

/* ------------------------------------------------------------------ */
/* Media                                                               */
/* ------------------------------------------------------------------ */

export interface MediaRef {
  mediaId: string;
  mime: string;
  size: number;
  kind: MediaKind;
  name?: string;
  width?: number;
  height?: number;
  durationMs?: number;
  /** Normalized 0..1 amplitude samples used to draw a voice note waveform. */
  waveform?: number[];
}

export interface MediaDTO {
  id: string;
  mime: string;
  size: number;
  kind: string;
  purpose: MediaPurpose;
  name: string | null;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  waveform: number[] | null;
  createdAt: string;
}

/* ------------------------------------------------------------------ */
/* Users                                                               */
/* ------------------------------------------------------------------ */

export interface UserSettingsDTO {
  pushEnabled: boolean;
  showPreview: boolean;
  storyNotifications: boolean;
  groupNotifications: boolean;
  readReceiptsEnabled: boolean;
  language: LanguageCode;
  theme: ThemePreference;
}

export interface UserSummary {
  id: string;
  name: string;
  avatarMediaId: string | null;
  online?: boolean;
  lastSeenAt?: string | null;
  /** True when the viewer is allowed to see last seen / online. */
  showLastSeen?: boolean;
}

export interface UserDTO {
  id: string;
  phone: string;
  name: string;
  bio: string;
  avatarMediaId: string | null;
  lastSeenPrivacy: LastSeenPrivacy;
  lastSeenAt: string | null;
  createdAt: string;
  settings: UserSettingsDTO;
  isNewUser?: boolean;
}

export interface ContactDTO {
  user: UserSummary;
  /** Name saved in the phone address book, when available. */
  phoneName?: string;
  isRegistered: boolean;
}

/* ------------------------------------------------------------------ */
/* Messages                                                            */
/* ------------------------------------------------------------------ */

export interface MessageLocation {
  latitude: number;
  longitude: number;
  address?: string;
}

export interface MessageContact {
  name: string;
  phone: string;
}

export interface StickerPayload {
  stickerId: string;
  name?: string;
  emoji?: string;
  /** Custom image sticker. Null for built-in emoji stickers. */
  media?: MediaRef;
  /** Built-in stickers are rendered as a large emoji glyph. */
  builtinEmoji?: string;
}

export interface MessagePayload {
  text?: string;
  media?: MediaRef;
  sticker?: StickerPayload;
  location?: MessageLocation;
  contact?: MessageContact;
}

export interface ReactionDTO {
  emoji: string;
  userId: string;
  createdAt: string;
}

export interface MessagePreview {
  id: string;
  senderId: string;
  senderName?: string;
  type: MessageType;
  text?: string;
  deleted?: boolean;
}

export interface MessageDTO {
  id: string;
  chatId: string;
  senderId: string;
  clientId: string;
  type: MessageType;
  payload: MessagePayload;
  replyToId: string | null;
  replyTo?: MessagePreview | null;
  forwardedFromId: string | null;
  createdAt: string;
  editedAt: string | null;
  deletedAt: string | null;
  sender?: UserSummary;
  reactions: ReactionDTO[];
  /** Ids of other chat members who received the message. */
  deliveredTo: string[];
  /** Ids of other chat members who read the message. */
  readBy: string[];
  starred?: boolean;
}

/* ------------------------------------------------------------------ */
/* Chats                                                               */
/* ------------------------------------------------------------------ */

export interface ChatMemberDTO {
  userId: string;
  role: MemberRole;
  user: UserSummary;
  joinedAt: string;
  lastReadAt: string | null;
  notificationLevel: NotificationLevel;
}

export interface ChatDTO {
  id: string;
  type: ChatType;
  name: string | null;
  avatarMediaId: string | null;
  createdById: string | null;
  createdAt: string;
  updatedAt: string;
  members: ChatMemberDTO[];
  lastMessage: MessageDTO | null;
  unreadCount: number;
  isPinned: boolean;
  isArchived: boolean;
  isMuted: boolean;
  mutedUntil: string | null;
  notificationLevel: NotificationLevel;
}

/* ------------------------------------------------------------------ */
/* Auth                                                                */
/* ------------------------------------------------------------------ */

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresAt: string;
}

export interface AuthResponse extends AuthTokens {
  user: UserDTO;
  isNewUser: boolean;
}

export interface OtpRequestResponse {
  expiresInSeconds: number;
  resendAfterSeconds: number;
  /** Only returned when the backend runs with OTP_DEV_MODE=true. */
  devCode?: string;
}

export interface MediaUploadResponse {
  media: MediaDTO;
}

/* ------------------------------------------------------------------ */
/* Stickers                                                            */
/* ------------------------------------------------------------------ */

export interface StickerDTO {
  id: string;
  packId: string;
  name: string | null;
  emoji: string | null;
  tags: string[];
  media: MediaRef | null;
  builtinEmoji: string | null;
  isFavorite: boolean;
  isRecent: boolean;
  createdById: string | null;
  createdAt: string;
}

export interface StickerPackDTO {
  id: string;
  name: string;
  isSystem: boolean;
  isOwn: boolean;
  creatorId: string | null;
  createdAt: string;
  stickers: StickerDTO[];
}

export interface GifDTO {
  id: string;
  title: string;
  previewUrl: string;
  mediaUrl: string;
  width: number;
  height: number;
}

export interface GifSearchResponse {
  provider: string;
  results: GifDTO[];
  next: string | null;
}

/* ------------------------------------------------------------------ */
/* Stories                                                             */
/* ------------------------------------------------------------------ */

export interface StoryDTO {
  id: string;
  userId: string;
  user: UserSummary;
  type: StoryType;
  text: string | null;
  media: MediaRef | null;
  backgroundColor: string | null;
  fontFamily: string | null;
  caption: string | null;
  privacy: StoryPrivacy;
  createdAt: string;
  expiresAt: string;
  viewedByMe: boolean;
  viewCount: number | null;
  isMine: boolean;
}

export interface StoryGroupDTO {
  user: UserSummary;
  isMine: boolean;
  allViewed: boolean;
  latestAt: string;
  stories: StoryDTO[];
}

export interface StoryViewerDTO {
  user: UserSummary;
  viewedAt: string;
}

/* ------------------------------------------------------------------ */
/* Notes                                                               */
/* ------------------------------------------------------------------ */

export interface NoteMediaPayload {
  media: MediaRef;
  durationMs?: number;
  waveform?: number[];
}

export interface NoteItemDTO {
  id: string;
  type: NoteItemType;
  text: string | null;
  media: MediaRef | null;
  order: number;
}

export interface NoteDTO {
  id: string;
  userId: string;
  title: string;
  items: NoteItemDTO[];
  isPinned: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface NoteItemInput {
  type: NoteItemType;
  text?: string;
  media?: MediaRef;
}

export interface NoteInput {
  title: string;
  items: NoteItemInput[];
  isPinned?: boolean;
}

/* ------------------------------------------------------------------ */
/* Calls                                                               */
/* ------------------------------------------------------------------ */

export interface CallDTO {
  id: string;
  callerId: string;
  calleeId: string;
  chatId: string | null;
  caller?: UserSummary;
  callee?: UserSummary;
  type: CallType;
  status: CallStatus;
  createdAt: string;
  answeredAt: string | null;
  endedAt: string | null;
  durationSeconds: number;
}

export type CallSignal =
  | { type: 'offer'; sdp: string }
  | { type: 'answer'; sdp: string }
  | { type: 'candidate'; candidate: string; sdpMid: string | null; sdpMLineIndex: number | null };

/* ------------------------------------------------------------------ */
/* Misc                                                                */
/* ------------------------------------------------------------------ */

export interface Paginated<T> {
  items: T[];
  nextCursor: string | null;
  hasMore: boolean;
}

export interface SearchResultsDTO {
  chats: ChatDTO[];
  users: UserSummary[];
}

export type ApiErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHORIZED'
  | 'TOKEN_EXPIRED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'RATE_LIMITED'
  | 'OTP_INVALID'
  | 'OTP_EXPIRED'
  | 'OTP_TOO_MANY_ATTEMPTS'
  | 'OTP_RESEND_TOO_SOON'
  | 'BLOCKED'
  | 'EDIT_WINDOW_PASSED'
  | 'UPLOAD_TOO_LARGE'
  | 'UNSUPPORTED_MEDIA'
  | 'PROVIDER_UNAVAILABLE'
  | 'INTERNAL_ERROR';

export interface ApiErrorBody {
  error: {
    code: ApiErrorCode;
    message: string;
    details?: unknown;
  };
}
