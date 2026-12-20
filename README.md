# Wasl — Real-time messaging app (React Native + Node.js)

Wasl is a complete WhatsApp-style messaging product:

- **`mobile/`** — cross-platform app built with Expo (SDK 58), React Native 0.88 and TypeScript (strict, zero `any`). Arabic (RTL, default), English and French.
- **`backend/`** — Node.js + TypeScript API: Express, Socket.IO, PostgreSQL (Prisma), Redis, S3-compatible storage, Firebase Cloud Messaging, SMS OTP providers.
- **`shared/`** — DTOs, enums, limits and socket event contracts shared by both sides.
- **`docs/`** — API reference, architecture, deployment guide, manual QA checklist and the generated OpenAPI document.

> The repository also still contains the original HTML5 game (**غزوة الكثبان — Sandstorm Boss Rush**) at the root (`index.html`, `css/`, `js/`, `docs/screenshots/`). Its readme moved to [docs/GAME_README.md](docs/GAME_README.md). Nothing in the game was changed.

---

## Features

**Accounts & privacy**
- Phone-number sign-in with a 6-digit OTP (Algeria `+213` by default, 18 country codes), pluggable SMS provider (`console` for dev, Twilio, Vonage).
- JWT access token (15 min) + rotating refresh tokens. Reuse of an old refresh token revokes the whole token family.
- Login rate limits, OTP attempt limits, input validation (zod) on every route and socket event.
- Block / unblock / report users; last seen & online privacy (`everybody` / `contacts` / `nobody`); read-receipt switch.
- Account deletion (profile anonymised; sessions revoked on every device).

**Chats**
- Private and group chats (admins, add/remove members, leave, rename, group photo), typing indicators, online / last seen.
- Text, photos, videos, voice notes (with waveform), documents, location, contact cards, stickers (built-in emoji + custom PNG/WebP packs), emoji picker, GIF search (Tenor / GIPHY, optional).
- Reply, forward to several chats, edit (15-minute window), delete for me / for everyone, copy, star, reactions, search in chat, shared-media gallery, image/video viewer.
- Message ticks: sent, delivered (all members), read (all members).
- Pin, archive, mute (8 h / 1 week / forever), unread counters, pagination, global search (chats, people, and locally cached message text).
- Offline-first: chats and messages are cached in SQLite; text messages are queued in an outbox and sent automatically when the socket reconnects.

**Stories (status)**
- Text, photo or 30-second video statuses, 24-hour lifetime, background/font choice, privacy (all contacts, selected contacts, only me), viewers list, replies as direct messages.

**Notes**
- Private notes with a title and ordered blocks: text, images, voice notes. Pin notes, search, share a note into any chat.

**Calls**
- 1-to-1 voice and video calls over WebRTC with Socket.IO signalling, call history, missed/declined/cancelled states, ring timeout, mute, camera toggle, camera switch.

**Notifications**
- Firebase Cloud Messaging push (data messages for messages, group messages, stories, incoming calls), per-user preferences (push, previews, stories, groups, muted chats).
- Android notification channel and foreground handler via `expo-notifications`.

**Look & feel**
- Light / dark / system themes, Arabic RTL layout, English and French, custom design system (teal palette), avatars with initials.

---

## Repository layout

```text
.
├── mobile/                 Expo app (see "Run the app")
│   ├── App.tsx
│   ├── src/api           REST client, token refresh, uploads with progress
│   ├── src/components    UI kit, message bubble, emoji & sticker pickers, voice note player
│   ├── src/db            SQLite cache + outbox (expo-sqlite)
│   ├── src/i18n          ar / en / fr translations
│   ├── src/navigation    React Navigation stacks and tabs
│   ├── src/screens       auth, chats, stories, notes, calls, settings
│   ├── src/services      socket, notifications, media picking/compression, WebRTC
│   ├── src/store         Zustand stores: prefs, auth, chats, calls
│   ├── e2e               Maestro flows (login, message, photo, status, note, settings)
│   └── eas.json          EAS build profiles
├── backend/
│   ├── prisma            schema, SQL migration, seed
│   ├── src/config        zod-validated environment
│   ├── src/lib           crypto, jwt, store (memory/Redis), storage (local/S3), fcm, gif, sms, rate limit
│   ├── src/middleware    auth
│   ├── src/realtime      Socket.IO server and event bus
│   ├── src/routes        REST routers
│   ├── src/services      business logic shared by REST and sockets
│   ├── tests             Jest unit + integration tests (embedded PostgreSQL)
│   └── Dockerfile
├── shared/                 @chat/shared package (types, constants, events)
├── docs/                   API.md, ARCHITECTURE.md, DEPLOYMENT.md, QA_CHECKLIST.md, openapi.json, GAME_README.md
├── docker-compose.yml      PostgreSQL + Redis + MinIO + backend
└── index.html, css/, js/   original game (unchanged)
```

---

## Quick start

### 1. Backend (Docker)

Requirements: Docker with Compose v2.

```bash
docker compose up -d --build
```

This starts PostgreSQL, Redis, MinIO (bucket `chat-media` is created automatically) and the backend on <http://localhost:4000>.

- Health check: `curl http://localhost:4000/health`
- Swagger UI: <http://localhost:4000/api/docs>
- OpenAPI JSON: <http://localhost:4000/api/openapi.json> (also saved in [docs/openapi.json](docs/openapi.json))

The stack runs in **development mode**: `OTP_DEV_MODE=true`, so the OTP code is returned by the API and shown on the OTP screen. Demo data is seeded on start (`SEED_ON_START=true`):

| Phone | Name |
|---|---|
| `+213555000001` | Amina |
| `+213555000002` | Yacine |
| `+213555000003` | Sara |

The seed also creates a private chat, a group chat, a story and a note.

### 2. Backend without Docker

Requirements: Node.js 22+, PostgreSQL 14+, Redis (optional in dev: an in-memory store is used when `REDIS_URL` is empty).

```bash
cd shared && npm install && npm run build
cd ../backend
npm install
cp .env.example .env            # edit DATABASE_URL, secrets, etc.
npx prisma migrate deploy       # or: npx prisma migrate dev
npm run prisma:seed             # optional demo data
npm run dev                     # http://localhost:4000
```

Useful commands:

```bash
npm run typecheck               # tsc --noEmit
npm test                        # 84 unit + integration tests (uses an embedded PostgreSQL, no server needed)
npm run build && npm start      # production build
npm run openapi                 # regenerate docs/openapi.json
```

### 3. Mobile app

Requirements: Node.js 22+, the Expo Go app (UI, chats, media, stories, notes) or a development build (calls, push).

```bash
cd mobile
npm install
export EXPO_PUBLIC_API_URL=http://10.0.2.2:4000   # Android emulator (see below for other targets)
npx expo start
```

`EXPO_PUBLIC_API_URL` must be reachable **from the phone**:

| Target | Value |
|---|---|
| Android emulator | `http://10.0.2.2:4000` |
| iOS simulator | `http://localhost:4000` |
| Real device (same Wi-Fi) | `http://<your-computer-LAN-IP>:4000` |

For real devices, also set `PUBLIC_API_URL` (backend) and `S3_PUBLIC_ENDPOINT` (if S3/MinIO is used) to the LAN IP, because media URLs are built from them.

```bash
npm run typecheck               # tsc --noEmit (0 errors)
npm test                        # Jest unit tests: helpers, offline merge logic, i18n parity
npm run lint                    # ESLint (expo config): 0 errors, 0 warnings
```

**Calls need a development build** (WebRTC is a native module, not available in Expo Go):

```bash
EXPO_PUBLIC_API_URL=http://10.0.2.2:4000 npx expo run:android     # local build on an emulator/device
# or, in the cloud (needs an Expo account):
npx eas-cli build --profile development --platform android
```

E2E flows: see [mobile/e2e/README.md](mobile/e2e/README.md) (Maestro).

---

## Documentation

- [docs/API.md](docs/API.md) — REST endpoints and Socket.IO events with payloads.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — how the pieces fit, security model, **limitations**.
- [docs/PHONE_DEPLOY.md](docs/PHONE_DEPLOY.md) — deploy the backend free on Render and build an Android APK with EAS using only a phone.
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) — VPS / cloud deployment, production checklist, EAS builds, store submission.
- [docs/QA_CHECKLIST.md](docs/QA_CHECKLIST.md) — manual test plan.
- [docs/openapi.json](docs/openapi.json) — OpenAPI 3.0 document (Swagger UI at `/api/docs`).
- [docs/GAME_README.md](docs/GAME_README.md) — the original game readme.

---

## What you must provide yourself (accounts & keys)

Nothing below is required to run locally with Docker: the defaults use local MinIO, console OTP and no push/GIF.

| Capability | Service | Where to configure |
|---|---|---|
| Real SMS OTP | Twilio or Vonage | `backend/.env`: `SMS_PROVIDER=twilio|vonage`, account credentials, `OTP_DEV_MODE=false` |
| Push notifications | Firebase Cloud Messaging (Android) + APNs key (iOS) | `FIREBASE_SERVICE_ACCOUNT_JSON` on the backend; `google-services.json` / `GoogleService-Info.plist` (via EAS credentials) for the app; `extra.eas.projectId` in `mobile/app.json` |
| Media storage | AWS S3, Cloudflare R2, Wasabi or your own MinIO | `STORAGE_DRIVER=s3` + `S3_*` variables |
| GIF search | Tenor or GIPHY | `GIF_PROVIDER=tenor|giphy` + API key |
| Error monitoring | Sentry | `SENTRY_DSN` |
| App builds & stores | Expo EAS, Google Play, Apple App Store | `mobile/eas.json`, `eas credentials`, store accounts |
| TURN server for calls behind strict NAT | e.g. metered.ca / Twilio TURN | Add your TURN URL/credentials to `ICE_CONFIG` in `mobile/src/services/webrtc.ts` |

Before going to production, also replace the placeholder secrets (JWT secrets, `ENCRYPTION_KEY`), set `NODE_ENV=production`, `OTP_DEV_MODE=false`, and a real `SMS_PROVIDER`. The backend refuses to start in production with development defaults.

---

## Known limitations

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#limitations) for the full list. Short version:

- Encryption is **TLS in transit + AES-256-GCM at rest on the server**. Full end-to-end encryption (Signal double ratchet, key verification, encrypted backups) is **not** implemented; the server can decrypt message payloads to build push previews.
- Calls use WebRTC with STUN only (public Google STUN). No TURN relay is configured, so calls can fail on symmetric NAT / some mobile networks. Calls are peer-to-peer and 1-to-1 only.
- Custom stickers keep their transparency but there is no automatic background removal.
- Message text is encrypted at rest, so full-text search of message text runs on the device (cached chats) — the server-side in-chat search decrypts in memory; global search covers chat names and people only.
- The app is verified by type checks, an Android bundle build, unit tests and backend integration tests. It has **not** been run on an emulator or a physical device in this environment, and push notifications, SMS, S3 and WebRTC were exercised only through fakes and integration tests.

---

## License

The messaging app code in `backend/`, `mobile/`, `shared/` and the new files in `docs/` is provided under the MIT License. The original game keeps its own [LICENSE](LICENSE).
