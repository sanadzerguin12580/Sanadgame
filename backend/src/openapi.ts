/**
 * OpenAPI 3 document served at /api/docs (Swagger UI) and /api/openapi.json.
 * The full socket event contract is documented in docs/API.md.
 */

type JsonSchema = Record<string, unknown>;

interface ParamDef {
  name: string;
  description?: string;
  schema?: JsonSchema;
}

interface OperationOptions {
  public?: boolean;
  description?: string;
  params?: string[];
  query?: ParamDef[];
  body?: JsonSchema;
  success?: string;
  successSchema?: JsonSchema;
  status?: string;
}

const errorContent = { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } };

function operation(tag: string, summary: string, options: OperationOptions = {}): Record<string, unknown> {
  const parameters: Array<Record<string, unknown>> = [];
  for (const name of options.params ?? []) {
    parameters.push({ name, in: 'path', required: true, schema: { type: 'string', format: 'uuid' } });
  }
  for (const query of options.query ?? []) {
    parameters.push({ name: query.name, in: 'query', required: false, description: query.description, schema: query.schema ?? { type: 'string' } });
  }
  const status = options.status ?? '200';
  const responses: Record<string, unknown> = {
    [status]: {
      description: 'Success',
      content: { 'application/json': { schema: options.successSchema ?? { type: 'object' } } },
    },
    '400': { description: 'Validation error', content: errorContent },
    '401': { description: 'Missing or expired access token', content: errorContent },
    '403': { description: 'Not allowed', content: errorContent },
    '404': { description: 'Not found', content: errorContent },
    '429': { description: 'Rate limited', content: errorContent },
  };
  return {
    tags: [tag],
    summary,
    ...(options.description ? { description: options.description } : {}),
    ...(options.public ? { security: [] } : { security: [{ bearerAuth: [] }] }),
    ...(parameters.length > 0 ? { parameters } : {}),
    ...(options.body ? { requestBody: { required: true, content: { 'application/json': { schema: options.body } } } } : {}),
    responses,
  };
}

const obj = (properties: Record<string, JsonSchema>, required: string[] = []): JsonSchema => ({
  type: 'object',
  properties,
  ...(required.length > 0 ? { required } : {}),
});
const str: JsonSchema = { type: 'string' };
const bool: JsonSchema = { type: 'boolean' };
const int: JsonSchema = { type: 'integer' };
const arr = (items: JsonSchema): JsonSchema => ({ type: 'array', items });
const ref = (name: string): JsonSchema => ({ $ref: `#/components/schemas/${name}` });

const phoneBody = obj({ phone: str }, ['phone']);

export const openApiDocument: Record<string, unknown> = {
  openapi: '3.0.3',
  info: {
    title: 'Chat App API',
    version: '1.0.0',
    description:
      'REST API for the real-time messaging app. Authenticate with the access token from /api/auth/otp/verify (Authorization: Bearer <token>). Realtime events use Socket.IO on the same host; see docs/API.md. Message payloads and notes are encrypted at rest (AES-256-GCM); transport is protected by TLS in production.',
  },
  servers: [{ url: 'http://localhost:4000', description: 'Local development' }],
  tags: [
    { name: 'Auth' },
    { name: 'Users' },
    { name: 'Chats' },
    { name: 'Messages' },
    { name: 'Media' },
    { name: 'Stickers' },
    { name: 'GIFs' },
    { name: 'Stories' },
    { name: 'Notes' },
    { name: 'Calls' },
    { name: 'Notifications' },
    { name: 'Search' },
  ],
  paths: {
    '/health': { get: operation('Auth', 'Health check', { public: true, successSchema: obj({ ok: bool }) }) },

    /* ---------------- Auth ---------------- */
    '/api/auth/otp/request': {
      post: operation('Auth', 'Request an OTP code by SMS', {
        public: true,
        body: phoneBody,
        successSchema: obj({ expiresInSeconds: int, resendAfterSeconds: int, devCode: str }),
        description: 'In development with OTP_DEV_MODE=true the code is also returned as devCode. Rate limited per IP and per phone number.',
      }),
    },
    '/api/auth/otp/verify': {
      post: operation('Auth', 'Verify OTP and sign in (creates the account on first login)', {
        public: true,
        body: obj({ phone: str, code: str, deviceInfo: str, platform: { type: 'string', enum: ['ios', 'android', 'web', 'unknown'] }, fcmToken: str }, ['phone', 'code']),
        successSchema: ref('AuthResponse'),
      }),
    },
    '/api/auth/refresh': {
      post: operation('Auth', 'Rotate the refresh token and get a new access token', {
        public: true,
        body: obj({ refreshToken: str }, ['refreshToken']),
        successSchema: ref('AuthResponse'),
      }),
    },
    '/api/auth/logout': {
      post: operation('Auth', 'Revoke the current refresh token or all sessions', { body: obj({ refreshToken: str, allDevices: bool, fcmToken: str }) }),
    },
    '/api/auth/account': {
      delete: operation('Auth', 'Delete the account (anonymizes the profile, revokes sessions)'),
    },

    /* ---------------- Users ---------------- */
    '/api/users/me': {
      get: operation('Users', 'Get my profile and settings', { successSchema: obj({ user: ref('User') }) }),
      patch: operation('Users', 'Update my profile, privacy and settings', {
        body: obj({
          name: str, bio: str, avatarMediaId: { type: 'string', nullable: true }, lastSeenPrivacy: { type: 'string', enum: ['EVERYBODY', 'CONTACTS', 'NOBODY'] },
          settings: obj({ pushEnabled: bool, showPreview: bool, storyNotifications: bool, groupNotifications: bool, readReceiptsEnabled: bool, language: { type: 'string', enum: ['ar', 'en', 'fr'] }, theme: { type: 'string', enum: ['system', 'light', 'dark'] } }),
        }),
        successSchema: obj({ user: ref('User') }),
      }),
    },
    '/api/users/search': {
      get: operation('Users', 'Search people by name or phone', { query: [{ name: 'q' }, { name: 'limit', schema: int }], successSchema: obj({ users: arr(ref('UserSummary')) }) }),
    },
    '/api/users/contacts': { get: operation('Users', 'List synced contacts that use the app', { successSchema: obj({ contacts: arr(ref('Contact')) }) }) },
    '/api/users/contacts/sync': {
      post: operation('Users', 'Sync phone address book entries and return registered contacts', {
        body: obj({ contacts: arr(obj({ phone: str, name: str }, ['phone'])) }, ['contacts']),
        successSchema: obj({ contacts: arr(ref('Contact')), matchedCount: int }),
      }),
    },
    '/api/users/blocked': { get: operation('Users', 'List blocked users', { successSchema: obj({ users: arr(ref('UserSummary')) }) }) },
    '/api/users/{id}': { get: operation('Users', 'Get a public profile', { params: ['id'], successSchema: obj({ user: ref('UserSummary') }) }) },
    '/api/users/{id}/block': {
      post: operation('Users', 'Block a user', { params: ['id'] }),
      delete: operation('Users', 'Unblock a user', { params: ['id'] }),
    },
    '/api/users/{id}/report': {
      post: operation('Users', 'Report a user', {
        params: ['id'],
        body: obj({ reason: { type: 'string', enum: ['spam', 'abuse', 'scam', 'impersonation', 'inappropriate', 'other'] }, details: str, chatId: str, messageId: str }, ['reason']),
      }),
    },

    /* ---------------- Chats ---------------- */
    '/api/chats': {
      get: operation('Chats', 'List my chats (pinned first)', { query: [{ name: 'filter', description: 'all (default) or archived', schema: { type: 'string', enum: ['all', 'archived'] } }], successSchema: obj({ chats: arr(ref('Chat')) }) }),
    },
    '/api/chats/private': {
      post: operation('Chats', 'Start (or reopen) a one-to-one chat', { body: obj({ userId: str }, ['userId']), status: '201', successSchema: obj({ chat: ref('Chat') }) }),
    },
    '/api/chats/group': {
      post: operation('Chats', 'Create a group chat', { body: obj({ name: str, memberIds: arr(str), avatarMediaId: str }, ['name', 'memberIds']), status: '201', successSchema: obj({ chat: ref('Chat') }) }),
    },
    '/api/chats/{id}': {
      get: operation('Chats', 'Get one chat with members and unread count', { params: ['id'], successSchema: obj({ chat: ref('Chat') }) }),
      patch: operation('Chats', 'Update group name or photo (admin only)', { params: ['id'], body: obj({ name: str, avatarMediaId: { type: 'string', nullable: true } }), successSchema: obj({ chat: ref('Chat') }) }),
    },
    '/api/chats/{id}/members': {
      post: operation('Chats', 'Add members to a group (admin only)', { params: ['id'], body: obj({ userIds: arr(str) }, ['userIds']), successSchema: obj({ chat: ref('Chat') }) }),
    },
    '/api/chats/{id}/members/{userId}': {
      delete: operation('Chats', 'Remove a member or leave a group', { params: ['id', 'userId'] }),
    },
    '/api/chats/{id}/admins': {
      post: operation('Chats', 'Promote a member to admin', { params: ['id'], body: obj({ userId: str }, ['userId']), successSchema: obj({ chat: ref('Chat') }) }),
    },
    '/api/chats/{id}/admins/{userId}': {
      delete: operation('Chats', 'Demote an admin (the group keeps at least one admin)', { params: ['id', 'userId'], successSchema: obj({ chat: ref('Chat') }) }),
    },
    '/api/chats/{id}/settings': {
      patch: operation('Chats', 'Per-chat settings: pin, archive, mute, notification level', {
        params: ['id'],
        body: obj({ isPinned: bool, isArchived: bool, isMuted: bool, mutedUntil: { type: 'string', format: 'date-time', nullable: true }, notificationLevel: { type: 'string', enum: ['ALL', 'MENTIONS', 'NONE'] } }),
        successSchema: obj({ chat: ref('Chat') }),
      }),
    },
    '/api/chats/{id}/read': {
      post: operation('Chats', 'Mark messages as read (REST fallback for the socket event)', { params: ['id'], body: obj({ messageIds: arr(str) }, ['messageIds']) }),
    },
    '/api/chats/{id}/delivered': {
      post: operation('Chats', 'Mark messages as delivered (REST fallback)', { params: ['id'], body: obj({ messageIds: arr(str) }, ['messageIds']) }),
    },
    '/api/chats/{id}/messages': {
      get: operation('Chats', 'Message history with cursor pagination (newest first)', {
        params: ['id'],
        query: [{ name: 'before', description: 'Message id cursor', schema: { type: 'string', format: 'uuid' } }, { name: 'limit', schema: int }],
        successSchema: obj({ items: arr(ref('Message')), nextCursor: { type: 'string', nullable: true }, hasMore: bool }),
      }),
      post: operation('Chats', 'Send a message over REST (idempotent through clientId)', {
        params: ['id'],
        body: obj({ clientId: str, type: { type: 'string', enum: ['TEXT', 'IMAGE', 'VIDEO', 'AUDIO', 'DOCUMENT', 'LOCATION', 'CONTACT', 'STICKER'] }, payload: { type: 'object' }, replyToId: { type: 'string', nullable: true } }, ['clientId', 'type', 'payload']),
        status: '201',
        successSchema: obj({ message: ref('Message') }),
      }),
    },
    '/api/chats/{id}/search': {
      get: operation('Chats', 'Search text inside one chat', { params: ['id'], query: [{ name: 'q' }], successSchema: obj({ messages: arr(ref('Message')) }) }),
    },
    '/api/chats/{id}/media': {
      get: operation('Chats', 'Media gallery of a chat', {
        params: ['id'],
        query: [{ name: 'type', schema: { type: 'string', enum: ['media', 'image', 'video', 'audio', 'document', 'sticker'] } }, { name: 'before' }, { name: 'limit', schema: int }],
        successSchema: obj({ items: arr(ref('Message')), nextCursor: { type: 'string', nullable: true }, hasMore: bool }),
      }),
    },

    /* ---------------- Messages ---------------- */
    '/api/messages/starred': { get: operation('Messages', 'List my starred messages', { successSchema: obj({ messages: arr(ref('Message')) }) }) },
    '/api/messages/{id}': {
      patch: operation('Messages', 'Edit my text message (within 15 minutes)', { params: ['id'], body: obj({ text: str }, ['text']), successSchema: obj({ message: ref('Message') }) }),
      delete: operation('Messages', 'Delete a message for me or for everyone', { params: ['id'], query: [{ name: 'scope', schema: { type: 'string', enum: ['me', 'everyone'] } }] }),
    },
    '/api/messages/{id}/reactions': {
      post: operation('Messages', 'Add or replace my emoji reaction', { params: ['id'], body: obj({ emoji: str }, ['emoji']), successSchema: obj({ reactions: arr(obj({ emoji: str, userId: str, createdAt: str })) }) }),
      delete: operation('Messages', 'Remove my reaction', { params: ['id'] }),
    },
    '/api/messages/{id}/star': {
      post: operation('Messages', 'Star a message', { params: ['id'] }),
      delete: operation('Messages', 'Unstar a message', { params: ['id'] }),
    },
    '/api/messages/forward': {
      post: operation('Messages', 'Forward messages to one or more chats', {
        body: obj({ messageIds: arr(str), chatIds: arr(str) }, ['messageIds', 'chatIds']),
        status: '201',
        successSchema: obj({ messages: arr(ref('Message')) }),
      }),
    },

    /* ---------------- Media ---------------- */
    '/api/media': {
      post: {
        ...operation('Media', 'Upload a file (multipart/form-data)', {
          successSchema: obj({ media: ref('Media') }),
          status: '201',
          description: 'Send the file in the "file" field plus "purpose" (chat, avatar, story, sticker, note) and optional durationMs, waveform (JSON array of 0..1) and name. Files are validated by magic bytes; executables and markup are rejected.',
        }),
        requestBody: {
          required: true,
          content: {
            'multipart/form-data': {
              schema: obj({ file: { type: 'string', format: 'binary' }, purpose: { type: 'string', enum: ['chat', 'avatar', 'story', 'sticker', 'note'] }, durationMs: int, waveform: str, name: str }, ['file', 'purpose']),
            },
          },
        },
      },
    },
    '/api/media/{id}': {
      get: operation('Media', 'Redirect to a short-lived signed URL (Authorization header or ?token=)', {
        params: ['id'],
        status: '302',
        description: 'Responds with 302 to a presigned S3 URL or a signed local URL. The link expires after MEDIA_URL_TTL_SECONDS.',
      }),
    },

    /* ---------------- Stickers & GIFs ---------------- */
    '/api/stickers/packs': {
      get: operation('Stickers', 'List system packs and my custom packs', { successSchema: obj({ packs: arr(ref('StickerPack')) }) }),
      post: operation('Stickers', 'Create a custom sticker pack', { body: obj({ name: str }, ['name']), status: '201', successSchema: obj({ pack: ref('StickerPack') }) }),
    },
    '/api/stickers/stickers': {
      post: operation('Stickers', 'Add a custom sticker (media uploaded with purpose=sticker, PNG/WebP, max 2 MB)', {
        body: obj({ packId: str, mediaId: str, emoji: str, name: str, tags: arr(str) }, ['packId', 'mediaId']),
        status: '201',
        successSchema: obj({ sticker: ref('Sticker') }),
      }),
    },
    '/api/stickers/stickers/{id}': { delete: operation('Stickers', 'Delete a custom sticker from my pack', { params: ['id'] }) },
    '/api/stickers/stickers/{id}/favorite': {
      post: operation('Stickers', 'Add a sticker to favorites', { params: ['id'], successSchema: obj({ sticker: ref('Sticker') }) }),
      delete: operation('Stickers', 'Remove a sticker from favorites', { params: ['id'], successSchema: obj({ sticker: ref('Sticker') }) }),
    },
    '/api/gifs/search': {
      get: operation('GIFs', 'Search GIFs through Tenor or GIPHY', {
        query: [{ name: 'q' }, { name: 'limit', schema: int }, { name: 'pos', description: 'Provider cursor' }],
        successSchema: obj({ provider: str, results: arr(ref('Gif')), next: { type: 'string', nullable: true } }),
        description: 'Returns 503 PROVIDER_UNAVAILABLE when GIF_PROVIDER is "none" or the API key is missing.',
      }),
    },

    /* ---------------- Stories ---------------- */
    '/api/stories': {
      get: operation('Stories', 'Story feed grouped by author (not expired)', { successSchema: obj({ groups: arr(ref('StoryGroup')) }) }),
      post: operation('Stories', 'Post a story (24 hour lifetime)', {
        body: obj({ type: { type: 'string', enum: ['IMAGE', 'VIDEO', 'TEXT'] }, text: str, caption: str, mediaId: str, backgroundColor: str, fontFamily: str, privacy: { type: 'string', enum: ['ALL_CONTACTS', 'SELECTED', 'ONLY_ME'] }, selectedUserIds: arr(str) }, ['type', 'privacy']),
        status: '201',
        successSchema: obj({ story: ref('Story') }),
      }),
    },
    '/api/stories/{id}': { delete: operation('Stories', 'Delete my story', { params: ['id'] }) },
    '/api/stories/{id}/view': { post: operation('Stories', 'Mark a story as viewed', { params: ['id'], successSchema: obj({ viewCount: int }) }) },
    '/api/stories/{id}/viewers': { get: operation('Stories', 'List viewers of my story', { params: ['id'], successSchema: obj({ viewers: arr(obj({ user: ref('UserSummary'), viewedAt: str })) }) }) },
    '/api/stories/{id}/reply': { post: operation('Stories', 'Reply to a story (sends a private message)', { params: ['id'], body: obj({ text: str }, ['text']) }) },

    /* ---------------- Notes ---------------- */
    '/api/notes': {
      get: operation('Notes', 'List my notes (optionally filtered by text)', { query: [{ name: 'q' }], successSchema: obj({ notes: arr(ref('Note')) }) }),
      post: operation('Notes', 'Create a note with text, image and voice items', {
        body: obj({ title: str, items: arr(obj({ type: { type: 'string', enum: ['TEXT', 'IMAGE', 'AUDIO'] }, text: str, media: { type: 'object' } })), isPinned: bool }),
        status: '201',
        successSchema: obj({ note: ref('Note') }),
      }),
    },
    '/api/notes/{id}': {
      get: operation('Notes', 'Get one note', { params: ['id'], successSchema: obj({ note: ref('Note') }) }),
      patch: operation('Notes', 'Update a note', { params: ['id'], body: obj({ title: str, items: arr({ type: 'object' }), isPinned: bool }), successSchema: obj({ note: ref('Note') }) }),
      delete: operation('Notes', 'Delete a note', { params: ['id'] }),
    },
    '/api/notes/{id}/share': {
      post: operation('Notes', 'Share a note into a chat as messages', { params: ['id'], body: obj({ chatId: str }, ['chatId']) }),
    },

    /* ---------------- Calls ---------------- */
    '/api/calls': {
      get: operation('Calls', 'Call history', { successSchema: obj({ calls: arr(ref('Call')) }) }),
      post: operation('Calls', 'Create a call record (then send call:invite over Socket.IO)', {
        body: obj({ calleeId: str, type: { type: 'string', enum: ['VOICE', 'VIDEO'] }, chatId: str }, ['calleeId', 'type']),
        status: '201',
        successSchema: obj({ call: ref('Call') }),
      }),
    },
    '/api/calls/{id}/invite': { post: operation('Calls', 'Re-send the incoming call event to the callee', { params: ['id'], successSchema: obj({ call: ref('Call') }) }) },
    '/api/calls/{id}/accept': { post: operation('Calls', 'Accept an incoming call', { params: ['id'], successSchema: obj({ call: ref('Call') }) }) },
    '/api/calls/{id}/decline': { post: operation('Calls', 'Decline an incoming call', { params: ['id'], successSchema: obj({ call: ref('Call') }) }) },
    '/api/calls/{id}/end': { post: operation('Calls', 'End or cancel a call', { params: ['id'], successSchema: obj({ call: ref('Call') }) }) },

    /* ---------------- Notifications ---------------- */
    '/api/notifications/token': {
      post: operation('Notifications', 'Register or refresh my FCM device token', { body: obj({ token: str, platform: { type: 'string', enum: ['ios', 'android', 'web', 'unknown'] } }, ['token', 'platform']) }),
      delete: operation('Notifications', 'Remove my FCM device token', { body: obj({ token: str }, ['token']) }),
    },

    /* ---------------- Search ---------------- */
    '/api/search': {
      get: operation('Search', 'Global search for chats and people', { query: [{ name: 'q' }], successSchema: obj({ chats: arr(ref('Chat')), users: arr(ref('UserSummary')) }) }),
    },
  },
  components: {
    securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
    },
    schemas: {
      Error: obj({ error: obj({ code: str, message: str, details: {} }, ['code', 'message']) }, ['error']),
      UserSummary: obj({ id: str, name: str, avatarMediaId: { type: 'string', nullable: true }, online: bool, lastSeenAt: { type: 'string', nullable: true }, showLastSeen: bool }, ['id', 'name']),
      User: obj({ id: str, phone: str, name: str, bio: str, avatarMediaId: { type: 'string', nullable: true }, lastSeenPrivacy: str, lastSeenAt: { type: 'string', nullable: true }, createdAt: str, settings: { type: 'object' } }, ['id', 'phone', 'name']),
      AuthResponse: obj({ accessToken: str, refreshToken: str, accessTokenExpiresAt: str, user: ref('User'), isNewUser: bool }, ['accessToken', 'refreshToken', 'user']),
      Contact: obj({ user: ref('UserSummary'), phoneName: str, isRegistered: bool }, ['user']),
      Media: obj({ id: str, mime: str, size: int, kind: str, purpose: str, name: { type: 'string', nullable: true }, width: { type: 'integer', nullable: true }, height: { type: 'integer', nullable: true }, durationMs: { type: 'integer', nullable: true }, waveform: arr(int) }, ['id', 'mime', 'size', 'kind']),
      Chat: obj({ id: str, type: { type: 'string', enum: ['PRIVATE', 'GROUP'] }, name: { type: 'string', nullable: true }, avatarMediaId: { type: 'string', nullable: true }, members: arr({ type: 'object' }), lastMessage: { allOf: [ref('Message')], nullable: true }, unreadCount: int, isPinned: bool, isArchived: bool, isMuted: bool, mutedUntil: { type: 'string', nullable: true }, notificationLevel: str }, ['id', 'type']),
      Message: obj({ id: str, chatId: str, senderId: str, clientId: str, type: str, payload: { type: 'object' }, replyToId: { type: 'string', nullable: true }, replyTo: { type: 'object', nullable: true }, forwardedFromId: { type: 'string', nullable: true }, createdAt: str, editedAt: { type: 'string', nullable: true }, deletedAt: { type: 'string', nullable: true }, sender: ref('UserSummary'), reactions: arr({ type: 'object' }), deliveredTo: arr(str), readBy: arr(str), starred: bool }, ['id', 'chatId', 'senderId', 'type', 'createdAt']),
      Sticker: obj({ id: str, packId: str, name: { type: 'string', nullable: true }, emoji: { type: 'string', nullable: true }, media: { allOf: [ref('Media')], nullable: true }, builtinEmoji: { type: 'string', nullable: true }, isFavorite: bool, isRecent: bool }, ['id', 'packId']),
      StickerPack: obj({ id: str, name: str, isSystem: bool, isOwn: bool, stickers: arr(ref('Sticker')) }, ['id', 'name']),
      Gif: obj({ id: str, title: str, previewUrl: str, mediaUrl: str, width: int, height: int }, ['id']),
      Story: obj({ id: str, userId: str, type: str, text: { type: 'string', nullable: true }, media: { allOf: [ref('Media')], nullable: true }, backgroundColor: { type: 'string', nullable: true }, fontFamily: { type: 'string', nullable: true }, caption: { type: 'string', nullable: true }, privacy: str, createdAt: str, expiresAt: str, viewedByMe: bool, viewCount: { type: 'integer', nullable: true }, isMine: bool }, ['id', 'userId', 'type']),
      StoryGroup: obj({ user: ref('UserSummary'), isMine: bool, allViewed: bool, latestAt: str, stories: arr(ref('Story')) }, ['user', 'stories']),
      Note: obj({ id: str, title: str, items: arr({ type: 'object' }), isPinned: bool, createdAt: str, updatedAt: str }, ['id', 'items']),
      Call: obj({ id: str, callerId: str, calleeId: str, chatId: { type: 'string', nullable: true }, type: { type: 'string', enum: ['VOICE', 'VIDEO'] }, status: str, createdAt: str, answeredAt: { type: 'string', nullable: true }, endedAt: { type: 'string', nullable: true }, durationSeconds: int }, ['id']),
    },
  },
};
