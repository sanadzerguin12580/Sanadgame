# API reference

Base URL: `http://localhost:4000` in development. The machine-readable OpenAPI 3.0 document is [openapi.json](openapi.json) and is served at `/api/openapi.json`, with Swagger UI at `/api/docs`.

## Conventions

- JSON request and response bodies (except `POST /api/media`, which is `multipart/form-data`).
- Authenticated routes need `Authorization: Bearer <accessToken>`.
- Errors always have the shape:

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Human readable text", "details": [] } }
```

- Error codes: `VALIDATION_ERROR`, `UNAUTHORIZED`, `TOKEN_EXPIRED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `RATE_LIMITED`, `OTP_INVALID`, `OTP_EXPIRED`, `OTP_TOO_MANY_ATTEMPTS`, `OTP_RESEND_TOO_SOON`, `BLOCKED`, `EDIT_WINDOW_PASSED`, `UPLOAD_TOO_LARGE`, `UNSUPPORTED_MEDIA`, `PROVIDER_UNAVAILABLE`, `INTERNAL_ERROR`.
- Dates are ISO-8601 strings. IDs are UUIDs. Paginated list responses are `{ "items": [...], "nextCursor": "uuid|null", "hasMore": true }` and cursors are passed back as `?before=<id>`.
- Types referenced below (`UserDTO`, `ChatDTO`, `MessageDTO`, `StoryDTO`, `NoteDTO`, `CallDTO`, …) are defined in `shared/src/types.ts`.

---

## Authentication

| Method & path | Body | Response / notes |
|---|---|---|
| `POST /api/auth/otp/request` | `{ phone }` (`+` and 6–15 digits) | `{ expiresInSeconds, resendAfterSeconds, devCode? }`. `devCode` only when `OTP_DEV_MODE=true`. |
| `POST /api/auth/otp/verify` | `{ phone, code, deviceInfo?, platform?: "ios"\|"android"\|"web"\|"unknown", fcmToken? }` | `{ accessToken, refreshToken, accessTokenExpiresAt, user, isNewUser }`. Creates the account on first login (empty name until profile setup). |
| `POST /api/auth/refresh` | `{ refreshToken, deviceInfo? }` | New token pair + `{ user }`. Rotates the refresh token; reusing a consumed token revokes all sessions of that token family. |
| `POST /api/auth/logout` (auth) | `{ refreshToken?, allDevices?, fcmToken? }` | `{ ok: true }`. Revokes the given refresh token (or all sessions), removes the push token. |
| `DELETE /api/auth/account` (auth) | — | `{ ok: true }`. Anonymises the profile (name `Deleted user`, phone `deleted:<id>`), revokes all sessions, disables the user. |

OTP rules: 6 digits, valid 5 minutes, max 5 verification attempts, resend cooldown 60 s, max 10 requests per phone per hour.

## Users

| Method & path | Body | Response |
|---|---|---|
| `GET /api/users/me` | — | `{ user: UserDTO }` |
| `PATCH /api/users/me` | `{ name?, bio?, avatarMediaId?, lastSeenPrivacy?: "EVERYBODY"\|"CONTACTS"\|"NOBODY", settings?: { pushEnabled?, showPreview?, storyNotifications?, groupNotifications?, readReceiptsEnabled?, language?: "ar"\|"en"\|"fr", theme?: "system"\|"light"\|"dark" } }` | `{ user: UserDTO }`. Broadcasts `user:updated` to chat partners and `chat:updated` when the public profile changed. |
| `GET /api/users/search?q=&limit=` | — | `{ users: UserSummary[] }` by name, or by phone when `q` has 5+ digits. |
| `GET /api/users/contacts` | — | `{ contacts: ContactDTO[] }` (registered contacts of the user). |
| `POST /api/users/contacts/sync` | `{ contacts: [{ phone, name? }] }` (max 1000) | `{ contacts: ContactDTO[], matchedCount }`. Only registered numbers are stored. |
| `GET /api/users/blocked` | — | `{ users: UserSummary[] }` |
| `GET /api/users/:id` | — | `{ user: UserSummary & { bio, phone (only for contacts), isBlocked, isContact } }` |
| `POST /api/users/:id/block` | — | `{ ok: true }` |
| `DELETE /api/users/:id/block` | — | `{ ok: true }` |
| `POST /api/users/:id/report` | `{ reason: "spam"\|"abuse"\|"scam"\|"impersonation"\|"inappropriate"\|"other", details?, chatId?, messageId? }` | `{ ok: true }` (rate limited: 20 per hour) |

## Chats

| Method & path | Body | Response |
|---|---|---|
| `GET /api/chats?filter=all\|archived` | — | `{ chats: ChatDTO[] }` sorted by `updatedAt`; `lastMessage`, `unreadCount`, `isPinned`, `isArchived`, `isMuted`, `mutedUntil`, `notificationLevel` are per viewer. |
| `POST /api/chats/private` | `{ userId }` | `{ chat }` — returns the existing private chat when there is one. |
| `POST /api/chats/group` | `{ name, memberIds: string[] (1..250), avatarMediaId? }` | `{ chat }` (201). Creator becomes `ADMIN`. |
| `GET /api/chats/:id` | — | `{ chat }` |
| `PATCH /api/chats/:id` (admin) | `{ name?, avatarMediaId? }` | `{ chat }` |
| `POST /api/chats/:id/members` (admin) | `{ userIds: string[] }` | `{ chat }` |
| `DELETE /api/chats/:id/members/:userId` | — | `{ ok: true }`. Admins remove members; anyone may remove themselves (leave). The last admin leaving promotes another member. |
| `POST /api/chats/:id/admins` (admin) | `{ userId }` | `{ chat }` |
| `DELETE /api/chats/:id/admins/:userId` (admin) | — | `{ chat }` |
| `PATCH /api/chats/:id/settings` | `{ isPinned?, isArchived?, isMuted?, mutedUntil?: ISO date \| null, notificationLevel?: "ALL"\|"MENTIONS"\|"NONE" }` | `{ chat }` (viewer-specific). |
| `POST /api/chats/:id/read` | `{ messageIds: string[] (1..200) }` | `{ ok: true }` — marks messages read by the caller and emits `receipt:update`. |
| `POST /api/chats/:id/delivered` | `{ messageIds: string[] }` | `{ ok: true }` |
| `GET /api/chats/:id/messages?limit=&before=` | — | `{ items, nextCursor, hasMore }` newest first (default 40, max 100). |
| `POST /api/chats/:id/messages` | `{ clientId (8..80), type, payload, replyToId? }` | `{ message }` (201). REST fallback for `message:send`; idempotent by `clientId`. |
| `GET /api/chats/:id/search?q=` | — | `{ messages: MessageDTO[] }` (max 50, decrypted in memory). |
| `GET /api/chats/:id/media?type=media\|image\|video\|audio\|document\|sticker&before=&limit=` | — | `{ items, nextCursor, hasMore }` newest first. |

### Message types and payloads

| `type` | `payload` |
|---|---|
| `TEXT` | `{ text }` (1..4096 chars, trimmed) |
| `IMAGE` | `{ media: MediaRef, text? }` (caption ≤ 1024) |
| `VIDEO` | `{ media: MediaRef, text? }` |
| `AUDIO` | `{ media: MediaRef }` (`media.durationMs` and `media.waveform` optional) |
| `DOCUMENT` | `{ media: MediaRef, text? }` |
| `LOCATION` | `{ location: { latitude, longitude, address? } }` |
| `CONTACT` | `{ contact: { name, phone } }` |
| `STICKER` | `{ sticker: { stickerId } }` — the server fills `builtinEmoji` or `media` from the sticker |

`MediaRef`: `{ mediaId, mime, size, kind, name?, width?, height?, durationMs?, waveform? }`. `kind` is `IMAGE | VIDEO | AUDIO | DOCUMENT | STICKER | AVATAR`.

## Messages

| Method & path | Body | Response |
|---|---|---|
| `GET /api/messages/starred` | — | `{ messages: MessageDTO[] }` (newest first, max 200) |
| `PATCH /api/messages/:id` | `{ text }` | `{ message }`. Only the sender, only `TEXT`, within 15 minutes (`EDIT_WINDOW_PASSED`). Sets `editedAt` and broadcasts `message:updated`. |
| `DELETE /api/messages/:id?scope=me\|everyone` | — | `{ ok: true, deletedForEveryone }`. `everyone`: sender only, within any time, keeps a tombstone (`deletedAt`, empty payload). |
| `POST /api/messages/:id/reactions` | `{ emoji }` (one emoji, replaces the caller's previous reaction) | `{ reactions: ReactionDTO[] }` |
| `DELETE /api/messages/:id/reactions` | — | `{ reactions }` |
| `POST /api/messages/:id/star` / `DELETE /api/messages/:id/star` | — | `{ ok: true }` (per user) |
| `POST /api/messages/forward` | `{ messageIds: string[] (1..20), chatIds: string[] (1..10) }` | `{ messages: MessageDTO[] }` (201). Copies each message into every target chat; messages you can no longer access are skipped. |

## Media

| Method & path | Body | Response |
|---|---|---|
| `POST /api/media` (multipart) | fields: `file` (single file), `purpose: CHAT\|AVATAR\|STORY\|STICKER\|NOTE`, `name?`, `durationMs?`, `waveform?` (JSON array of numbers 0..1, max 240) | `{ media: MediaDTO }` (201). |
| `GET /api/media/:id` (auth) | — | `302` redirect to a short-lived signed URL (S3 presign or local `/uploads/<key>?exp=&sig=`). |

Limits per purpose:

| Purpose | Allowed types | Max size |
|---|---|---|
| `CHAT` | images (jpeg/png/webp/gif), video (mp4/quicktime/webm/3gpp), audio (m4a/mp4/aac/mpeg/ogg/webm/wav/3gpp), documents (pdf, doc(x), xls(x), ppt(x), txt, csv, zip, rtf) | 15 MB image · 100 MB video · 20 MB audio · 50 MB document |
| `AVATAR` | jpeg/png/webp | 5 MB |
| `STORY` | images, video | 15 MB image · 100 MB video |
| `STICKER` | png, webp | 2 MB |
| `NOTE` | images, audio | 15 MB image · 20 MB audio |

Executable and script extensions are always rejected, whatever the declared mime type.

## Stickers and GIFs

| Method & path | Body | Response |
|---|---|---|
| `GET /api/stickers/packs` | — | `{ packs: StickerPackDTO[] }` — system packs, the user's packs, and packs containing favourites. |
| `POST /api/stickers/packs` | `{ name }` | `{ pack }` (201) — personal pack. |
| `POST /api/stickers/stickers` | `{ packId, mediaId, emoji?, name?, tags? }` | `{ sticker }` (201). `mediaId` must be an uploaded `STICKER` owned by the caller; pack must be the caller's. |
| `DELETE /api/stickers/stickers/:id` | — | `{ ok: true }` — own stickers only. |
| `POST /api/stickers/stickers/:id/favorite` / `DELETE …/favorite` | — | `{ sticker }` |
| `GET /api/gifs/search?q=&limit=&pos=` | — | `{ provider, results: GifDTO[], next }`. Returns `503 PROVIDER_UNAVAILABLE` when `GIF_PROVIDER=none` or the key is missing. |

## Stories

| Method & path | Body | Response |
|---|---|---|
| `GET /api/stories` | — | `{ groups: StoryGroupDTO[] }` — non-expired stories grouped by author (own group first is not guaranteed; sort by `isMine`). |
| `POST /api/stories` | `{ type: "TEXT"\|"IMAGE"\|"VIDEO", text? (≤700), caption?, mediaId?, backgroundColor? (\|#RRGGBB), fontFamily?: "system"\|"serif"\|"mono"\|"rounded"\|"bold"\|"light", privacy: "ALL_CONTACTS"\|"SELECTED"\|"ONLY_ME", selectedUserIds? }` | `{ story }` (201). `TEXT` needs `text`; `IMAGE`/`VIDEO` need a `STORY` media of the caller (video ≤ 30 s). Rate limit: 60 per hour. |
| `DELETE /api/stories/:id` | — | `{ ok: true }` (author only) |
| `POST /api/stories/:id/view` | — | `{ viewCount }` (idempotent per viewer; not allowed for the author) |
| `GET /api/stories/:id/viewers` | — | `{ viewers: StoryViewerDTO[] }` (author only) |
| `POST /api/stories/:id/reply` | `{ text }` | `{ ok: true }`. Sends a text message that quotes the story in the private chat with the author (creates the chat if needed). |

Stories expire 24 hours after creation and are purged by a background job (including their media).

## Notes

| Method & path | Body | Response |
|---|---|---|
| `GET /api/notes?q=` | — | `{ notes: NoteDTO[] }` — own notes, pinned first, newest first; `q` filters on title and text blocks. |
| `POST /api/notes` | `{ title? (≤120), items: [{ type: "TEXT"\|"IMAGE"\|"AUDIO", text?, media? }] (≤50), isPinned? }` | `{ note }` (201) |
| `GET /api/notes/:id` | — | `{ note }` |
| `PATCH /api/notes/:id` | `{ title?, items?, isPinned? }` | `{ note }` |
| `DELETE /api/notes/:id` | — | `{ ok: true }` |
| `POST /api/notes/:id/share` | `{ chatId }` | `{ ok: true }`. Posts the note title and text blocks as a formatted text message in the chat. |

## Calls

| Method & path | Body | Response |
|---|---|---|
| `GET /api/calls` | — | `{ calls: CallDTO[] }` — last 100 calls involving the user, newest first. |
| `POST /api/calls` | `{ calleeId, type: "VOICE"\|"VIDEO", chatId? }` | `{ call }` (201, status `RINGING`). Blocked users get `403 BLOCKED`. |
| `POST /api/calls/:id/invite` (caller) | — | `{ call }`. Emits `call:incoming` to the callee and sends a push. `409` if the call is no longer ringing or is older than 45 s. |
| `POST /api/calls/:id/accept` (callee) | — | `{ call }` (status `ANSWERED`); emits `call:accepted` to the caller. |
| `POST /api/calls/:id/decline` (callee) | — | `{ call }` (status `DECLINED`); emits `call:declined` to both. |
| `POST /api/calls/:id/end` (either) | — | `{ call }`. `RINGING` + caller → `CANCELLED`; `RINGING` + callee → `DECLINED`; `ANSWERED` → `ENDED` with `durationSeconds`. Emits `call:ended` to both. |

## Notifications and search

| Method & path | Body | Response |
|---|---|---|
| `POST /api/notifications/token` | `{ token, platform: "ios"\|"android"\|"web"\|"unknown" }` | `{ ok: true }` — registers the FCM/APNs device token for the caller. |
| `DELETE /api/notifications/token` | `{ token }` | `{ ok: true }` |
| `GET /api/search?q=` | — | `{ chats: ChatDTO[], users: UserSummary[] }` — chats by name / private partner name, people by name or phone. Message text is searched on the device. |

## Health and docs

| Method & path | Response |
|---|---|
| `GET /health` | `{ status: "ok", uptime }` |
| `GET /api/openapi.json` | OpenAPI 3.0 document |
| `GET /api/docs` | Swagger UI |

---

## Socket.IO

URL: `ws(s)://<API>/socket.io`, transport `websocket`, handshake auth `{ token: accessToken }`.
Handshake failures use the error messages `UNAUTHORIZED` or `TOKEN_EXPIRED`; refresh the token and reconnect.

Client → server events that expect an acknowledgement use `(payload, ack)` where `ack` receives `{ ok: true, data }` or `{ ok: false, error: { code, message } }`.

### Client → server

| Event | Payload | Ack data | Notes |
|---|---|---|---|
| `message:send` | `{ chatId, clientId, type, payload, replyToId? }` | `MessageDTO` | Same rules as `POST /api/chats/:id/messages`. |
| `message:edit` | `{ messageId, text }` | `MessageDTO` | Sender only, 15-minute window. |
| `message:react` | `{ messageId, emoji }` | `ReactionDTO[]` | |
| `message:delivered` | `{ chatId, messageIds }` | `null` | Optional ack. |
| `message:read` | `{ chatId, messageIds }` | `null` | Optional ack. |
| `typing:set` | `{ chatId, isTyping }` | — | Membership checked; broadcast to the chat. |
| `presence:subscribe` | `userIds: string[]` | — | Server answers with one `presence:update` per visible user. |
| `call:invite` | `{ callId, calleeId, type, chatId? }` | `CallDTO` | Same as `POST /api/calls/:id/invite`. |
| `call:accept` / `call:decline` / `call:end` | `{ callId }` | `null` | Same as the REST calls. |
| `call:signal` | `{ callId, toUserId, signal }` | `null` | `signal` is `{ type: "offer", sdp }`, `{ type: "answer", sdp }` or `{ type: "candidate", candidate, sdpMid, sdpMLineIndex }`. |

### Server → client

| Event | Payload | When |
|---|---|---|
| `message:new` | `MessageDTO` | A message was created in one of the user's chats (sent by anyone, including the user's other devices). |
| `message:updated` | `{ chatId, message, onlyForUserId? }` | Edit, reaction change, star change, tombstone. When `onlyForUserId` is set, only that user should apply it. |
| `message:deleted` | `{ chatId, messageId, deletedForEveryone, deletedBy }` | Delete for everyone (or for me, delivered to the user's devices). |
| `receipt:update` | `{ chatId, messageIds, userId, status: "delivered"\|"read", at }` | A member delivered or read messages. |
| `typing` | `{ chatId, userId, isTyping }` | Typing indicator changed. |
| `presence:update` | `{ userId, online, lastSeenAt, visible }` | Presence of a chat partner changed, or an answer to `presence:subscribe`. |
| `chat:new` | `ChatDTO` | The user was added to a chat (or a chat was created with them). |
| `chat:updated` | `ChatDTO` | Viewer-specific chat update (new message, member changes, settings). |
| `chat:removed` | `{ chatId, userId }` | A member left/was removed; when `userId` is the current user the chat is gone from their list. |
| `story:new` | `StoryDTO` | A contact published a story visible to the user. |
| `story:deleted` | `{ storyId, userId }` | A story was deleted or expired. |
| `story:viewed` | `{ storyId, viewerId, viewedAt, viewCount }` | Sent to the author when someone views a story. |
| `user:updated` | `UserDTO` | A chat partner changed their profile (consumers update names/avatars). |
| `note:changed` | `{ userId }` | The user's notes changed on another device. |
| `call:incoming` | `CallDTO` | Someone is calling the user. |
| `call:accepted` | `{ callId, byUserId }` | The callee accepted. The caller starts the WebRTC offer. |
| `call:declined` | `{ callId, byUserId }` | The callee declined. |
| `call:ended` | `{ callId, reason }` | `reason`: `ended`, `cancelled`, `declined`, `missed`, `failed`. |
| `call:signal` | `{ callId, fromUserId, signal }` | Relay of a WebRTC offer, answer or ICE candidate. |

### Rooms

- `user:<userId>` — every socket of a user (used for direct events such as `call:*`, `presence:update`, `user:updated`).
- `chat:<chatId>` — every connected member of a chat (used for `message:*`, `typing`, `receipt:update`).
- `story:feed` — connected users for `story:*` events.
