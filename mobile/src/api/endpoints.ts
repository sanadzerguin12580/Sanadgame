import type {
  AuthResponse,
  AuthTokens,
  CallDTO,
  CallType,
  ChatDTO,
  ContactDTO,
  GifSearchResponse,
  MediaDTO,
  MediaPurpose,
  MediaRef,
  MessageDTO,
  MessagePayload,
  MessageType,
  NoteDTO,
  NoteInput,
  NotificationLevel,
  OtpRequestResponse,
  Paginated,
  SearchResultsDTO,
  StickerDTO,
  StickerPackDTO,
  StoryDTO,
  StoryGroupDTO,
  StoryPrivacy,
  StoryViewerDTO,
  ThemePreference,
  LastSeenPrivacy,
  UserDTO,
  UserSettingsDTO,
  UserSummary,
  LanguageCode,
} from '@chat/shared';
import { apiRequest, apiUpload, type UploadFile } from './client';

/* ------------------------------------------------------------------ */
/* Auth                                                                */
/* ------------------------------------------------------------------ */

export const authApi = {
  requestOtp: (phone: string) => apiRequest<OtpRequestResponse>('/api/auth/otp/request', { method: 'POST', body: { phone }, auth: false }),
  verifyOtp: (input: { phone: string; code: string; deviceInfo?: string; platform?: 'ios' | 'android' | 'web' | 'unknown'; fcmToken?: string }) =>
    apiRequest<AuthResponse>('/api/auth/otp/verify', { method: 'POST', body: input, auth: false }),
  refresh: (refreshToken: string) => apiRequest<AuthResponse>('/api/auth/refresh', { method: 'POST', body: { refreshToken }, auth: false }),
  logout: (body: { refreshToken?: string; allDevices?: boolean; fcmToken?: string }) => apiRequest<{ ok: boolean }>('/api/auth/logout', { method: 'POST', body }),
  deleteAccount: () => apiRequest<{ ok: boolean }>('/api/auth/account', { method: 'DELETE' }),
};

/* ------------------------------------------------------------------ */
/* Users                                                               */
/* ------------------------------------------------------------------ */

export interface ProfileUpdate {
  name?: string;
  bio?: string;
  avatarMediaId?: string | null;
  lastSeenPrivacy?: LastSeenPrivacy;
  settings?: Partial<UserSettingsDTO>;
}

export interface PublicProfile extends UserSummary {
  bio?: string;
  phone?: string | null;
  isBlocked?: boolean;
  isContact?: boolean;
}

export const usersApi = {
  me: () => apiRequest<{ user: UserDTO }>('/api/users/me'),
  updateMe: (body: ProfileUpdate) => apiRequest<{ user: UserDTO }>('/api/users/me', { method: 'PATCH', body }),
  search: (query: string) => apiRequest<{ users: UserSummary[] }>(`/api/users/search?q=${encodeURIComponent(query)}`),
  contacts: () => apiRequest<{ contacts: ContactDTO[] }>('/api/users/contacts'),
  syncContacts: (contacts: { phone: string; name?: string }[]) => apiRequest<{ contacts: ContactDTO[]; matchedCount: number }>('/api/users/contacts/sync', { method: 'POST', body: { contacts } }),
  block: (userId: string) => apiRequest<{ ok: boolean }>(`/api/users/${userId}/block`, { method: 'POST' }),
  unblock: (userId: string) => apiRequest<{ ok: boolean }>(`/api/users/${userId}/block`, { method: 'DELETE' }),
  blocked: () => apiRequest<{ users: UserSummary[] }>('/api/users/blocked'),
  report: (userId: string, body: { reason: string; details?: string; chatId?: string; messageId?: string }) => apiRequest<{ ok: boolean }>(`/api/users/${userId}/report`, { method: 'POST', body }),
  get: (userId: string) => apiRequest<{ user: PublicProfile }>(`/api/users/${userId}`),
};

/* ------------------------------------------------------------------ */
/* Chats & messages                                                    */
/* ------------------------------------------------------------------ */

export type MessagePage = Paginated<MessageDTO>;

export const chatsApi = {
  list: (filter: 'all' | 'archived' = 'all') => apiRequest<{ chats: ChatDTO[] }>(`/api/chats?filter=${filter}`),
  get: (chatId: string) => apiRequest<{ chat: ChatDTO }>(`/api/chats/${chatId}`),
  createPrivate: (userId: string) => apiRequest<{ chat: ChatDTO }>('/api/chats/private', { method: 'POST', body: { userId } }),
  createGroup: (body: { name: string; memberIds: string[]; avatarMediaId?: string | null }) => apiRequest<{ chat: ChatDTO }>('/api/chats/group', { method: 'POST', body }),
  updateGroup: (chatId: string, body: { name?: string; avatarMediaId?: string | null }) => apiRequest<{ chat: ChatDTO }>(`/api/chats/${chatId}`, { method: 'PATCH', body }),
  addMembers: (chatId: string, userIds: string[]) => apiRequest<{ chat: ChatDTO }>(`/api/chats/${chatId}/members`, { method: 'POST', body: { userIds } }),
  removeMember: (chatId: string, userId: string) => apiRequest<{ ok: boolean }>(`/api/chats/${chatId}/members/${userId}`, { method: 'DELETE' }),
  promote: (chatId: string, userId: string) => apiRequest<{ chat: ChatDTO }>(`/api/chats/${chatId}/admins`, { method: 'POST', body: { userId } }),
  demote: (chatId: string, userId: string) => apiRequest<{ chat: ChatDTO }>(`/api/chats/${chatId}/admins/${userId}`, { method: 'DELETE' }),
  updateSettings: (chatId: string, body: { isPinned?: boolean; isArchived?: boolean; isMuted?: boolean; mutedUntil?: string | null; notificationLevel?: NotificationLevel }) =>
    apiRequest<{ chat: ChatDTO }>(`/api/chats/${chatId}/settings`, { method: 'PATCH', body }),
  messages: (chatId: string, before?: string | null, limit = 40) =>
    apiRequest<MessagePage>(`/api/chats/${chatId}/messages?limit=${limit}${before ? `&before=${before}` : ''}`),
  sendMessage: (chatId: string, body: { clientId: string; type: MessageType; payload: MessagePayload; replyToId?: string | null }) =>
    apiRequest<{ message: MessageDTO }>(`/api/chats/${chatId}/messages`, { method: 'POST', body }),
  read: (chatId: string, messageIds: string[]) => apiRequest<{ ok: boolean }>(`/api/chats/${chatId}/read`, { method: 'POST', body: { messageIds } }),
  delivered: (chatId: string, messageIds: string[]) => apiRequest<{ ok: boolean }>(`/api/chats/${chatId}/delivered`, { method: 'POST', body: { messageIds } }),
  search: (chatId: string, query: string) => apiRequest<{ messages: MessageDTO[] }>(`/api/chats/${chatId}/search?q=${encodeURIComponent(query)}`),
  media: (chatId: string, type: string, before?: string | null) =>
    apiRequest<MessagePage>(`/api/chats/${chatId}/media?type=${type}${before ? `&before=${before}` : ''}`),
};

export const messagesApi = {
  edit: (messageId: string, text: string) => apiRequest<{ message: MessageDTO }>(`/api/messages/${messageId}`, { method: 'PATCH', body: { text } }),
  remove: (messageId: string, scope: 'me' | 'everyone') => apiRequest<{ ok: boolean; deletedForEveryone: boolean }>(`/api/messages/${messageId}?scope=${scope}`, { method: 'DELETE' }),
  react: (messageId: string, emoji: string) => apiRequest<{ reactions: MessageDTO['reactions'] }>(`/api/messages/${messageId}/reactions`, { method: 'POST', body: { emoji } }),
  unreact: (messageId: string) => apiRequest<{ reactions: MessageDTO['reactions'] }>(`/api/messages/${messageId}/reactions`, { method: 'DELETE' }),
  star: (messageId: string) => apiRequest<{ ok: boolean }>(`/api/messages/${messageId}/star`, { method: 'POST' }),
  unstar: (messageId: string) => apiRequest<{ ok: boolean }>(`/api/messages/${messageId}/star`, { method: 'DELETE' }),
  starred: () => apiRequest<{ messages: MessageDTO[] }>('/api/messages/starred'),
  forward: (messageIds: string[], chatIds: string[]) => apiRequest<{ messages: MessageDTO[] }>('/api/messages/forward', { method: 'POST', body: { messageIds, chatIds } }),
};

/* ------------------------------------------------------------------ */
/* Media                                                               */
/* ------------------------------------------------------------------ */

export const mediaApi = {
  upload: (file: UploadFile, purpose: MediaPurpose, extras: { durationMs?: number; waveform?: number[]; name?: string } = {}, onProgress?: (ratio: number) => void) => {
    const fields: Record<string, string> = { purpose };
    if (extras.durationMs !== undefined) fields.durationMs = String(Math.round(extras.durationMs));
    if (extras.waveform && extras.waveform.length > 0) fields.waveform = JSON.stringify(extras.waveform);
    if (extras.name) fields.name = extras.name;
    return apiUpload<{ media: MediaDTO }>('/api/media', file, fields, onProgress);
  },
};

/** Build a media reference from an uploaded MediaDTO. */
export function toMediaRef(media: MediaDTO, extras: { durationMs?: number; waveform?: number[]; name?: string } = {}): MediaRef {
  const waveform = extras.waveform ?? (media.waveform && media.waveform.length > 0 ? media.waveform : undefined);
  return {
    mediaId: media.id,
    mime: media.mime,
    size: media.size,
    kind: media.kind as MediaRef['kind'],
    ...(extras.name ?? media.name ? { name: extras.name ?? media.name ?? undefined } : {}),
    ...(media.width ? { width: media.width } : {}),
    ...(media.height ? { height: media.height } : {}),
    ...(extras.durationMs ?? media.durationMs ?? undefined) !== undefined ? { durationMs: (extras.durationMs ?? media.durationMs ?? undefined) as number } : {},
    ...(waveform ? { waveform } : {}),
  };
}

/* ------------------------------------------------------------------ */
/* Stickers & GIFs                                                     */
/* ------------------------------------------------------------------ */

export const stickersApi = {
  packs: () => apiRequest<{ packs: StickerPackDTO[] }>('/api/stickers/packs'),
  createPack: (name: string) => apiRequest<{ pack: StickerPackDTO }>('/api/stickers/packs', { method: 'POST', body: { name } }),
  addSticker: (body: { packId: string; mediaId: string; emoji?: string; name?: string; tags?: string[] }) => apiRequest<{ sticker: StickerDTO }>('/api/stickers/stickers', { method: 'POST', body }),
  deleteSticker: (stickerId: string) => apiRequest<{ ok: boolean }>(`/api/stickers/stickers/${stickerId}`, { method: 'DELETE' }),
  favorite: (stickerId: string) => apiRequest<{ sticker: StickerDTO }>(`/api/stickers/stickers/${stickerId}/favorite`, { method: 'POST' }),
  unfavorite: (stickerId: string) => apiRequest<{ sticker: StickerDTO }>(`/api/stickers/stickers/${stickerId}/favorite`, { method: 'DELETE' }),
  searchGifs: (query: string, pos?: string | null) => apiRequest<GifSearchResponse>(`/api/gifs/search?q=${encodeURIComponent(query)}${pos ? `&pos=${encodeURIComponent(pos)}` : ''}`),
};

/* ------------------------------------------------------------------ */
/* Stories                                                             */
/* ------------------------------------------------------------------ */

export interface CreateStoryRequest {
  type: 'IMAGE' | 'VIDEO' | 'TEXT';
  text?: string;
  caption?: string;
  mediaId?: string;
  backgroundColor?: string;
  fontFamily?: string;
  privacy: StoryPrivacy;
  selectedUserIds?: string[];
}

export const storiesApi = {
  feed: () => apiRequest<{ groups: StoryGroupDTO[] }>('/api/stories'),
  create: (body: CreateStoryRequest) => apiRequest<{ story: StoryDTO }>('/api/stories', { method: 'POST', body }),
  remove: (storyId: string) => apiRequest<{ ok: boolean }>(`/api/stories/${storyId}`, { method: 'DELETE' }),
  view: (storyId: string) => apiRequest<{ viewCount: number }>(`/api/stories/${storyId}/view`, { method: 'POST' }),
  viewers: (storyId: string) => apiRequest<{ viewers: StoryViewerDTO[] }>(`/api/stories/${storyId}/viewers`),
  reply: (storyId: string, text: string) => apiRequest<{ ok: boolean }>(`/api/stories/${storyId}/reply`, { method: 'POST', body: { text } }),
};

/* ------------------------------------------------------------------ */
/* Notes                                                               */
/* ------------------------------------------------------------------ */

export const notesApi = {
  list: (query = '') => apiRequest<{ notes: NoteDTO[] }>(`/api/notes${query ? `?q=${encodeURIComponent(query)}` : ''}`),
  get: (noteId: string) => apiRequest<{ note: NoteDTO }>(`/api/notes/${noteId}`),
  create: (body: NoteInput) => apiRequest<{ note: NoteDTO }>('/api/notes', { method: 'POST', body }),
  update: (noteId: string, body: Partial<NoteInput>) => apiRequest<{ note: NoteDTO }>(`/api/notes/${noteId}`, { method: 'PATCH', body }),
  remove: (noteId: string) => apiRequest<{ ok: boolean }>(`/api/notes/${noteId}`, { method: 'DELETE' }),
  share: (noteId: string, chatId: string) => apiRequest<{ ok: boolean }>(`/api/notes/${noteId}/share`, { method: 'POST', body: { chatId } }),
};

/* ------------------------------------------------------------------ */
/* Calls, notifications, search                                        */
/* ------------------------------------------------------------------ */

export const callsApi = {
  history: () => apiRequest<{ calls: CallDTO[] }>('/api/calls'),
  start: (body: { calleeId: string; type: CallType; chatId?: string | null }) => apiRequest<{ call: CallDTO }>('/api/calls', { method: 'POST', body }),
  invite: (callId: string) => apiRequest<{ call: CallDTO }>(`/api/calls/${callId}/invite`, { method: 'POST' }),
  accept: (callId: string) => apiRequest<{ call: CallDTO }>(`/api/calls/${callId}/accept`, { method: 'POST' }),
  decline: (callId: string) => apiRequest<{ call: CallDTO }>(`/api/calls/${callId}/decline`, { method: 'POST' }),
  end: (callId: string) => apiRequest<{ call: CallDTO }>(`/api/calls/${callId}/end`, { method: 'POST' }),
};

export const notificationsApi = {
  registerToken: (token: string, platform: 'ios' | 'android' | 'web' | 'unknown') => apiRequest<{ ok: boolean }>('/api/notifications/token', { method: 'POST', body: { token, platform } }),
  removeToken: (token: string) => apiRequest<{ ok: boolean }>('/api/notifications/token', { method: 'DELETE', body: { token } }),
};

export const searchApi = {
  global: (query: string) => apiRequest<SearchResultsDTO>(`/api/search?q=${encodeURIComponent(query)}`),
};

export type { AuthTokens, LanguageCode, ThemePreference };
