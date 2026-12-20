# Architecture

## Overview

```text
┌─────────────────────────── mobile (Expo / React Native) ───────────────────────────┐
│  Screens (React Navigation)                                                        │
│     │  uses                                                                            │
│  Zustand stores  ── prefs (theme, language)                                         │
│                  ── auth (tokens, user, session)                                    │
│                  ── chat (chats, messages, typing, presence, outbox)                │
│                  ── calls (active call, WebRTC peer, streams)                       │
│     │                                                                                 │
│  api/client (fetch + token refresh + XHR upload)      services/socket (Socket.IO)    │
│  db/ (expo-sqlite cache + outbox)                     services/webrtc (lazy require) │
└───────────────┬───────────────────────────────────────────────┬─────────────────────┘
                │ HTTPS /api/*                                  │ WSS /socket.io
┌───────────────▼───────────────────────────────────────────────▼─────────────────────┐
│                         backend (Node.js + TypeScript)                               │
│  Express routes ── middleware/auth ── services/* ── Prisma ── PostgreSQL             │
│  Socket.IO server ── realtime/bus (rooms user:<id>, chat:<id>)                       │
│  lib/store: Redis (presence, typing, rate limits) or in-memory fallback              │
│  lib/storage: S3 driver or local driver (HMAC-signed /uploads URLs)                  │
│  lib/fcm (Firebase Admin) · lib/sms (console/Twilio/Vonage) · lib/gif (Tenor/GIPHY)  │
└──────────────────────────────────────────────────────────────────────────────────────┘
```

`shared/` (`@chat/shared`) is imported by both sides: DTO types, enums, limits, socket event maps and the room naming helpers. The mobile package depends on it with `file:../shared`; Metro is configured with `watchFolders` so it resolves outside the app folder. After changing `shared/src`, run `cd shared && npm run build` (backend and mobile consume `shared/dist`).

## Backend

| Layer | Files | Notes |
|---|---|---|
| Config | `src/config/env.ts` | zod-validated env. In production: non-default JWT secrets, a 64-hex `ENCRYPTION_KEY`, `OTP_DEV_MODE=false`, `SMS_PROVIDER != console`, S3 credentials when `STORAGE_DRIVER=s3`. |
| HTTP | `src/app.ts`, `src/routes/*` | Helmet, CORS, JSON limit 1 MB, pino-http logging, `/health`, Swagger UI at `/api/docs`. Every route validates input with zod and returns `{ error: { code, message, details? } }`. |
| Auth | `src/services/auth.ts`, `src/lib/jwt.ts`, `src/middleware/auth.ts` | OTP (hashed, 5-minute TTL, max 5 attempts, resend cooldown, hourly caps) → access token (JWT HS256, 15 min) + refresh token (random, stored hashed, rotated on every refresh). Reuse of a consumed refresh token revokes the token family. `requireAuth` also checks the `user:disabled:<id>` flag written on account deletion. |
| Domain | `src/services/*` | Pure business logic shared by REST routes and socket handlers (membership + block checks, message normalisation, DTO serialisation, broadcasts). |
| Realtime | `src/realtime/socket.ts`, `src/realtime/bus.ts` | Socket.IO authenticated with the access token (`UNAUTHORIZED` / `TOKEN_EXPIRED` on handshake failure). On connection: join `user:<id>` and every `chat:<id>`, mark presence online, deliver pending messages. Listeners are registered before async setup so no early event is lost. |
| Store | `src/lib/store.ts` | Redis when `REDIS_URL` is set, otherwise an in-memory store (single instance only). Used for presence socket sets, typing indicators, rate limits and disabled users. |
| Media | `src/services/media.ts`, `src/lib/storage.ts` | Multer memory upload → type sniffing with `file-type` + extension blocklist + per-purpose mime/size limits → stored under a random key. Clients read media through `GET /api/media/:id` which returns a `302` to a short-lived signed URL (S3 presign or local HMAC signature). Images are dimension-checked with `image-size`. |
| Crypto | `src/lib/crypto.ts` | AES-256-GCM with a random IV per value, format `v1.<iv>.<tag>.<ciphertext>` (base64url). Used for message, story and note payloads (and OTP codes / refresh tokens are stored hashed). |
| Push | `src/services/notifications.ts`, `src/lib/fcm.ts` | FCM HTTP v1 via `firebase-admin`. Push is sent only when the recipient has no online socket, respects per-user switches and per-chat mute, and never includes content when `showPreview=false`. |
| Jobs | `src/jobs.ts` | Periodic cleanup: expire stories past 24 h + delete their media, expire stale ringing calls (→ `MISSED`), prune expired OTPs. |

### Message pipeline

1. Sender emits `message:send { chatId, clientId, type, payload, replyToId? }` (or `POST /api/chats/:id/messages`). `clientId` makes sending idempotent.
2. `sendMessageAndBroadcast`: membership + block checks → payload normalisation (lengths, media ownership/kind, coordinates, phone) → payload encrypted at rest → row inserted → DTO built.
3. `message:new` is emitted to the chat room (sender's other devices included). `chat:updated` refreshes chat lists (unread counts, last message). Offline recipients get an FCM push.
4. Recipients acknowledge delivery (`message:delivered`) and read (`message:read`) over the socket or REST; the server updates receipts and broadcasts `receipt:update`. `receipt:update` is only accepted from members and only for messages they did not send.

### Presence and typing

Presence lives in `lib/presence` on top of the store (a Redis set per user). On the first socket a user is `online`; on the last disconnect `lastSeenAt` is written and `presence:update` is broadcast to chat partners, filtered by the user's `lastSeenPrivacy` (everybody / contacts who saved them / nobody). Typing is keyed by `(chatId, userId)` with a short TTL and broadcast to the chat room.

### Stories and notes

- Stories: type `TEXT | IMAGE | VIDEO`, privacy `ALL_CONTACTS | SELECTED | ONLY_ME`, `expiresAt = createdAt + 24h`. Feeds group non-expired stories per author. Views are recorded once per viewer; `VIEWERS` and `viewCount` are only returned to the author. Replying to a story creates (or reuses) the private chat and sends a text message that quotes the story.
- Notes are always private to their author (`GET/PATCH/DELETE /api/notes/:id` enforce ownership). `POST /api/notes/:id/share` copies the note's items as a text message into a chat the user belongs to.

### Calls

REST creates the `Call` row (`POST /api/calls`, status `RINGING`). The caller then calls `POST /api/calls/:id/invite` which emits `call:incoming` to the callee and sends a high-priority FCM push. Accept / decline / end update the row and emit `call:accepted` / `call:declined` / `call:ended`. WebRTC SDP and ICE candidates travel through `call:signal` (relayed by the server only between the two participants, only while the call is ringing or answered). A job marks calls still `RINGING` after 45 s as `MISSED` and emits `call:ended`.

## Mobile app

### State stores (Zustand)

- **prefs** — theme (`system | light | dark`) and language (`ar | en | fr`), persisted in SQLite `kv`, applied to i18next on change. RTL is applied through explicit direction-aware styles (`flexDirection: row-reverse`, `textAlign`, `writingDirection`) from `useTheme()`; `I18nManager.forceRTL` is not used, so switching language never needs an app reload.
- **auth** — tokens, user, pending phone number. Hydrates from SQLite, validates the session with `GET /api/users/me`, connects the socket, and exposes `logout`, `deleteAccount`, `handleSessionExpired` (clears caches and returns to the login stack).
- **chat** — chats, messages per chat, pagination cursors, typing map, presence map, outbox. `receive*` actions are called by the socket service. `openChat` shows cached messages first, then refreshes from the server, then marks unread messages read.
- **calls** — active call (phase `outgoing | incoming | connecting | connected | ended`), local/remote `MediaStream`s, WebRTC peer handle.

### Offline outbox

`sendText` / `sendPayload` create an optimistic message with id `local:<clientId>` and an outbox row (SQLite). `flushOutbox` sends pending items over REST (`POST /api/chats/:id/messages`):

- Success → the server message (same `clientId`) replaces the optimistic copy, the outbox row is deleted.
- Network error, timeout, 401, 429 or 5xx → the item stays pending and the loop stops; the outbox is flushed again on socket `connect` and on manual retry.
- Other 4xx (validation, blocked, …) → the item is marked failed; the bubble shows Retry / Delete.

Media is uploaded (with progress) before the message is queued; if the upload fails the user sees an error and can try again. GIFs are downloaded to the cache and uploaded as `image/gif`, custom stickers as PNG/WebP up to 2 MB, avatars as 512 px JPEG.

### Realtime client

`services/socket.ts` connects with `auth: { token }`. On `TOKEN_EXPIRED`/`UNAUTHORIZED` it refreshes the token once (single-flight) and reconnects; if refresh fails the session is cleared. The REST client (`api/client.ts`) does the same for HTTP 401s. On `connect` the app refreshes chats and flushes the outbox.

### Calls client

`services/webrtc.ts` lazy-requires `react-native-webrtc` (absent in Expo Go → `WebRtcUnavailableError`, shown as an explanatory dialog). Caller: `startCall` → open camera/mic → create peer connection → `invite`. On `call:accepted` → create offer and send it via `call:signal`. Callee: `acceptIncoming` → open media → peer connection → on offer: answer. ICE candidates are queued until the remote description is set. `RTCPeerConnection` state `connected` starts the duration timer, `failed` ends the call. `CallScreen` is opened/closed from a listener in `RootNavigator`.

### Notifications

`services/notifications.ts` installs the foreground handler and Android channel, and registers the native FCM/APNs device token with `POST /api/notifications/token`. Tapping a notification with a `chatId` in its data opens that chat.

### Local database (`db/index.ts`)

Tables: `kv` (preferences, auth cache), `chats`, `messages` (indexed by chat + created_at), `outbox`. Server messages replace the matching `local:<clientId>` row. The cache is cleared on logout and account deletion.

## Security model

| Concern | Measure |
|---|---|
| Transport | TLS in production (terminate HTTPS/WSS at the reverse proxy). Helmet security headers, CORS allow-list. |
| Passwords | None — authentication is OTP only; OTP codes are stored hashed with TTL and attempt limits. |
| Sessions | Short-lived JWT access tokens, hashed rotating refresh tokens with reuse detection, logout (this device / all devices), disabled-user flag on deletion. |
| Authorisation | Every chat/message/media/story/note/call access checks membership, ownership or block state server-side; socket events and REST share the same services. |
| Input | zod schemas on routes, socket events, upload metadata and query params; strict objects reject unknown fields. |
| Uploads | Mime sniffing, extension blocklist, per-purpose allow-lists and size caps, random storage keys, no user-controlled paths. Local files are served only via signed, expiring URLs with `nosniff` and a sandbox CSP. |
| Data at rest | Message / story / note payloads and notes' text encrypted with AES-256-GCM (`ENCRYPTION_KEY`). Media objects are stored as uploaded (not encrypted) and only reachable through signed URLs. |
| Rate limits | Per-route and per-user limits in the store: OTP request/verify, refresh, user search, contact sync, reports, uploads, GIF search, story creation, global search. |
| Logging | pino structured logs; message payloads, tokens and OTP codes are never logged (the console SMS provider prints only in development). |

### Limitations

These are real gaps, not TODOs that are "done":

1. **No end-to-end encryption.** The design is TLS in transit + AES-256-GCM at rest on the server. The server holds the key and can read payloads (it does so to create push previews and in-chat search). A Signal-style double ratchet, identity-key verification and encrypted key backup are not implemented.
2. **Calls:** STUN only (Google public STUN); no TURN credentials are shipped, so calls fail on symmetric NAT and some mobile carriers. Calls are 1-to-1 only; group calls, call waiting, hold, speaker routing control, ringtone/vibration management and Bluetooth routing are not implemented. Video uses the camera; screen sharing is not supported.
3. **Voice notes:** the waveform is built from recorder metering at ~100 ms intervals (expo-audio). Exact recording duration may differ slightly from the file's duration. Voice notes are capped at 5 minutes on the client (the upload schema accepts up to 60 minutes and the server enforces the audio size limit of 20 MB).
4. **Stickers:** custom stickers are square PNG uploads (max 2 MB, resized to 512 px). There is no automatic background removal; a photo used as a sticker keeps its background.
5. **Message search:** message text is encrypted at rest. Global search covers chat names and people on the server; message-text search runs on the device over cached chats, and in-chat search is a server endpoint that decrypts matching rows in memory (works only for chats you are a member of).
6. **Push notifications:** FCM data messages are handled by `expo-notifications` for foreground display; inline reply from the notification shade is not implemented (opening the app navigates to the chat when the payload contains `chatId`). Push delivery depends on your own Firebase/APNs credentials and an EAS build.
7. **Contact sync:** device phone numbers are normalised to international format with `+213` assumed for local numbers without a country code. Syncing does not detect country codes for other countries.
8. **Media:** images are compressed to JPEG (max 1600 px) except GIFs; video is uploaded as recorded (up to 100 MB) without transcoding or thumbnail generation (the first frame is shown by the player). Save-to-gallery is not implemented in the in-app viewer.
9. **Platforms:** Android is the primary target. iOS code paths exist (permissions, plugins, build profiles) but were not built or tested here. Web (`expo start --web`) is not a supported target for this app (SQLite, WebRTC binding, notifications).
10. **Verification status:** in the build environment there was no emulator, device, Docker daemon, PostgreSQL/Redis server or external account. What was verified: backend unit + integration tests (84), backend build and typecheck, mobile typecheck (0 errors), mobile Jest tests (54), an Android JS bundle export (`expo export --platform android`). Not verified by execution: UI on a device, camera/mic/location/contacts/notifications, WebRTC media, SMS/FCM/S3/GIF providers, `docker compose up`, EAS builds.
