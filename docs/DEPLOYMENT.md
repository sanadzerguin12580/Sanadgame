# Deployment guide

This guide covers running the backend in production, building the mobile app with EAS and submitting it to the stores. Nothing here was executed in the build environment (no Docker daemon, no cloud accounts), so treat the commands as the recommended path and verify them in your own environment.

---

## 1. Backend on a VPS (recommended, Docker Compose)

Requirements: a Linux VPS with Docker + Compose v2, a domain (e.g. `api.example.com`), ports 80/443 open.

1. **Clone the repository** on the server and create `backend/.env` from `backend/.env.example` with production values:

```bash
cp backend/.env.example backend/.env
```

2. **Generate secrets** (never reuse the examples):

```bash
openssl rand -hex 48   # JWT_ACCESS_SECRET
openssl rand -hex 48   # JWT_REFRESH_SECRET
openssl rand -hex 32   # ENCRYPTION_KEY (must be exactly 64 hex characters)
```

3. **Production settings** (at minimum):

```dotenv
NODE_ENV=production
PORT=4000
CORS_ORIGINS=https://your-domain.example
LOG_LEVEL=info

DATABASE_URL=postgresql://chat:<strong-db-password>@postgres:5432/chat_app?schema=public
REDIS_URL=redis://redis:6379

JWT_ACCESS_SECRET=...
JWT_REFRESH_SECRET=...
ENCRYPTION_KEY=...
ACCESS_TOKEN_TTL_SECONDS=900
REFRESH_TOKEN_TTL_DAYS=30

OTP_DEV_MODE=false
SMS_PROVIDER=twilio            # or vonage
TWILIO_ACCOUNT_SID=...
TWILIO_AUTH_TOKEN=...
TWILIO_FROM=+1...

PUBLIC_API_URL=https://api.example.com
STORAGE_DRIVER=s3
S3_ENDPOINT=https://<account>.r2.cloudflarestorage.com   # or AWS S3 endpoint
S3_PUBLIC_ENDPOINT=https://<account>.r2.cloudflarestorage.com
S3_REGION=auto
S3_BUCKET=wasl-media
S3_ACCESS_KEY=...
S3_SECRET_KEY=...
S3_FORCE_PATH_STYLE=true

FIREBASE_SERVICE_ACCOUNT_JSON={"type":"service_account", ...}
GIF_PROVIDER=tenor
TENOR_API_KEY=...
```

The backend **refuses to start** in production when `OTP_DEV_MODE=true`, `SMS_PROVIDER=console`, JWT secrets are still the example values, `ENCRYPTION_KEY` is not 64 hex characters, or `STORAGE_DRIVER=s3` without credentials. This is intentional.

Keep `ENCRYPTION_KEY` safe and backed up: changing it makes existing encrypted message, story and note payloads unreadable.

4. **Compose file for production.** `docker-compose.yml` at the repository root is tuned for local development (development mode, placeholder secrets, `SEED_ON_START=true`, OTP in the API response). Create `docker-compose.prod.yml` next to it, or use the compose file with an override. Example:

```yaml
services:
  postgres:
    image: postgres:16-alpine
    restart: always
    environment:
      POSTGRES_USER: chat
      POSTGRES_PASSWORD: <strong-db-password>
      POSTGRES_DB: chat_app
    volumes:
      - pgdata:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U chat -d chat_app"]
      interval: 10s
      retries: 10

  redis:
    image: redis:7-alpine
    restart: always
    command: ["redis-server", "--appendonly", "yes"]
    volumes:
      - redisdata:/data
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 10s
      retries: 10

  backend:
    build:
      context: .
      dockerfile: backend/Dockerfile
    restart: always
    env_file: backend/.env
    environment:
      DATABASE_URL: postgresql://chat:<strong-db-password>@postgres:5432/chat_app?schema=public
      REDIS_URL: redis://redis:6379
    depends_on:
      postgres:
        condition: service_healthy
      redis:
        condition: service_healthy
    ports:
      - "127.0.0.1:4000:4000"
    volumes:
      - uploads:/app/backend/uploads

volumes:
  pgdata:
  redisdata:
  uploads:
```

5. **HTTPS reverse proxy.** Terminate TLS in front of `127.0.0.1:4000` (Caddy is the shortest path; it obtains certificates automatically and supports WebSocket upgrades):

```caddyfile
api.example.com {
    reverse_proxy 127.0.0.1:4000
}
```

With nginx, `proxy_pass http://127.0.0.1:4000;` plus `proxy_http_version 1.1;` and the `Upgrade` / `Connection "upgrade"` headers are needed for Socket.IO.

6. **Start and verify:**

```bash
docker compose -f docker-compose.prod.yml up -d --build
curl https://api.example.com/health
docker compose -f docker-compose.prod.yml logs -f backend
```

The container entrypoint runs `npx prisma migrate deploy` before `node dist/index.js`. Set `SEED_ON_START=false` (default) in production.

7. **Backups:** schedule `pg_dump` of the PostgreSQL volume and a copy of the S3/local media bucket. The database contains hashed credentials; media objects are not encrypted at rest by the app.

### Managed platforms (Railway, Render, Fly.io)

The same `backend/Dockerfile` works on managed container platforms. Create the services below and set the variables from `backend/.env.example` (production values):

| Service | Notes |
|---|---|
| PostgreSQL | Copy its connection string to `DATABASE_URL` (add `?schema=public`). |
| Redis | Copy its URL to `REDIS_URL`. |
| Backend (Docker, build context = repository root, Dockerfile `backend/Dockerfile`) | Set the env vars, `PUBLIC_API_URL=https://<service-domain>`, and the provider-specific `PORT` if needed. Use the platform's health check path `/health`. |
| Object storage | Cloudflare R2, AWS S3 or Wasabi: create a bucket, an access key pair, and set the `S3_*` variables. Bucket CORS is not needed because media is fetched by signed GET URLs from the app. |
| Firebase | Project settings → Service accounts → *Generate new private key*. Paste the JSON on one line into `FIREBASE_SERVICE_ACCOUNT_JSON` (or use the platform's secret file mount and `FIREBASE_SERVICE_ACCOUNT_FILE`). |

---

## 2. Third-party setup

### SMS (real OTP)

- **Twilio:** buy a number or a Messaging Service; set `SMS_PROVIDER=twilio`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM`. The backend sends `Your Wasl verification code is 123456` (configurable in `src/lib/sms.ts` if you want another wording) and checks the Twilio API response.
- **Vonage:** `SMS_PROVIDER=vonage`, `VONAGE_API_KEY`, `VONAGE_API_SECRET`, `VONAGE_FROM`.
- Set `OTP_DEV_MODE=false`. The OTP screen only shows the dev code when the API returns `devCode`.

### Firebase Cloud Messaging (push)

1. Create a Firebase project, add an Android app with package `com.waslchat.app` (or your own package id, see below) and download `google-services.json`.
2. Create an iOS app with your bundle id; create an APNs key (Apple Developer account) and upload it to Firebase (Project settings → Cloud Messaging → Apple app configuration).
3. Backend: put the service account JSON in `FIREBASE_SERVICE_ACCOUNT_JSON`.
4. Mobile (EAS): run `eas credentials`, upload `google-services.json` for Android and the APNs key (or let EAS create one) for iOS.
5. Mobile: set `extra.eas.projectId` in `mobile/app.json` to your Expo project id (EAS requires it for push) and `googleServicesFile` in `android` if EAS does not manage it.

Push messages are sent only when the recipient has no online socket. Without FCM configuration the backend simply skips push (it logs a warning once) and the app still receives everything in real time while open.

### GIF search

Create a Tenor API key (Google Cloud → Tenor API) or a GIPHY API key, then set `GIF_PROVIDER=tenor|giphy` and the matching key. With `GIF_PROVIDER=none` the GIF tab shows "GIF search is not configured on this server".

### TURN relay for calls

Calls use public Google STUN and work on most home Wi-Fi and mobile networks, but not behind symmetric NAT. For production-grade calls, create a TURN service (for example Twilio Network Traversal Service or a self-hosted coturn) and add it to `ICE_CONFIG` in `mobile/src/services/webrtc.ts`:

```ts
const ICE_CONFIG = {
  iceServers: [
    { urls: ['stun:stun.l.google.com:19302'] },
    { urls: ['turn:global.turn.example.com:3478'], username: '...', credential: '...' },
  ],
  iceCandidatePoolSize: 4,
};
```

You must also set `UIBackgroundModes` (`voip` is already declared on iOS) and handle CallKit/ConnectionService for system-level incoming call UI if you need calls to ring on a locked screen; the current implementation delivers `call:incoming` over the socket and a high-priority push when the app is backgrounded.

---

## 3. Mobile builds (Expo Application Services)

> Phone-only setup (free backend on Render + APK with EAS, no computer): see [PHONE_DEPLOY.md](PHONE_DEPLOY.md).

### Before your first build

1. Change the app identity:
   - `mobile/app.json`: `expo.slug`, `ios.bundleIdentifier`, `android.package` (currently `com.waslchat.app`; change it to your own reverse domain if you own one).
   - `mobile/eas.json`: `submit.production` (`appleId`, `ascAppId`, `appleTeamId`, `serviceAccountKeyPath`).
2. Set the API URL per build profile in `mobile/eas.json` (`env.EXPO_PUBLIC_API_URL`); the repository values are placeholders (`https://api.example.com`, `http://192.168.1.10:4000`).
3. Build assets: replace the default icons in `mobile/assets/` with your own (`icon.png` 1024×1024, adaptive icons, splash).
4. Install the CLI: `npm install -g eas-cli`, then `eas login` and `eas init` (creates the Expo project and prints the project id — put it in `app.json` → `extra.eas.projectId`).

### Development build (needed for calls and push)

```bash
cd mobile
eas build --profile development --platform android
# install the APK on the device/emulator, then:
EXPO_PUBLIC_API_URL=http://10.0.2.2:4000 npx expo start --dev-client
```

Local native builds are also possible: `npx expo run:android` / `npx expo run:ios` (requires Android Studio / Xcode).

### Preview APK (testers)

```bash
eas build --profile preview --platform android      # APK, internal distribution
eas build --profile preview --platform ios          # needs a registered device (internal distribution)
```

### Production

```bash
eas build --profile production --platform android   # Android App Bundle (.aab)
eas build --profile production --platform ios       # IPA for App Store Connect
```

`production` uses `autoIncrement: true`; make sure `appVersionSource` / `versionCode` in `eas.json` match your store strategy. Android signing: let EAS manage the keystore (`eas credentials`) or provide your own.

### Submit

```bash
eas submit --profile production --platform android   # Google Play, track "internal" by default
eas submit --profile production --platform ios       # App Store Connect
```

Complete the store listings manually (screenshots, privacy policy URL, data-safety form). Declare: phone number, contacts (optional sync), photos/videos, microphone, camera, location (only when sharing a location), messages.

### App permissions (already declared in `app.json`)

- Android: `INTERNET`, `CAMERA`, `RECORD_AUDIO`, `MODIFY_AUDIO_SETTINGS`, `READ_CONTACTS`, `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION`, `POST_NOTIFICATIONS`, `VIBRATE`.
- iOS: usage strings for photo library (read/add), camera, microphone and contacts, plus background modes `audio`, `voip`, `remote-notification`.

---

## 4. Operations checklist

- [ ] Real JWT secrets and a backed-up `ENCRYPTION_KEY` (64 hex chars).
- [ ] `NODE_ENV=production`, `OTP_DEV_MODE=false`, real SMS provider tested on a real phone.
- [ ] HTTPS/WSS working through the reverse proxy; `PUBLIC_API_URL` is the HTTPS URL.
- [ ] PostgreSQL and media bucket backups scheduled and restore tested once.
- [ ] Redis reachable; test presence by connecting from two devices.
- [ ] Firebase service account configured; push received with the app in background and killed.
- [ ] S3 bucket is **private** (media only through presigned URLs); `S3_PUBLIC_ENDPOINT` is reachable from phones.
- [ ] GIF provider key set, or the GIF tab is acceptable to be disabled.
- [ ] TURN server added if users on mobile carriers cannot connect calls.
- [ ] Monitoring: Sentry DSN (if used), log retention, uptime check on `/health`.
- [ ] Store listings, privacy policy URL and data-safety forms submitted.
