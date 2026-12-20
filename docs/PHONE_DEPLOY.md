# Deploy and test from a phone only

Goal: put the backend online for free, build an Android APK with EAS, and
install it on your phone. No computer is needed.

What you get with these steps:

- Backend on **Render** (free web service + free PostgreSQL), deployed from
  GitHub branch **`chat-app`**. Render builds the `backend/Dockerfile` image
  from `render.yaml`. Main is not changed; the game files are not touched.
- APK built on **Expo EAS** servers. The phone only uploads the code.
- Test mode: the login code (OTP) is shown on the OTP screen, so you do not
  need an SMS provider. Demo users are created on start.

---

## Step 0 — Put the code on GitHub

Render and the APK build both read the code from GitHub, branch **`chat-app`**.
All app files are committed and pushed to `chat-app`. Branch `main` is not
changed, and the game files are not touched.

Check on GitHub: open <https://github.com/sanadzerguin12580/Sanadgame> and
tap the branch dropdown. `chat-app` must be in the list.

Then continue.

---

## Step 1 — Deploy the backend on Render (free)

Do this in the phone browser.

1. Open <https://render.com> and sign up with your GitHub account
   (no card is needed for the free plan).
2. Tap **New** → **Blueprint**.
3. Connect the repository `sanadzerguin12580/Sanadgame`.
4. In the form, set the **branch** to **`chat-app`**. Leave the Blueprint
   path as `render.yaml`.
5. Render shows the `render.yaml` file (one web service and one database).
   Tap **Apply** / **Deploy**.
6. Wait about 5–10 minutes. Render builds the Docker image, creates the free
   PostgreSQL database, runs the database migrations and loads the demo data.
7. When the service is **Live**, open this link in the phone browser:

   <https://wasl-backend-bk0z.onrender.com/health>

   You must see `{"ok":true,"service":"chat-backend",...}`.

To confirm the branch: open the service → **Settings** → **Build & Deploy**.
The branch must be `chat-app`. `render.yaml` also sets `branch: chat-app` for
the web service.

### If Render gives the service another name

`wasl-backend` may already be taken by someone else on Render. Then Render
shows an error about the name, or your URL looks like
`https://wasl-backend-ab12.onrender.com`.

Fix it in two places:

1. On Render, open the service → **Settings** → **Environment** → edit
   `PUBLIC_API_URL` to your real URL (for example
   `https://wasl-backend-ab12.onrender.com`) → **Save**.
2. In `mobile/eas.json` (on the `chat-app` branch), set
   `build.preview.env.EXPO_PUBLIC_API_URL` to the same URL. You can edit it
   in Termux with `nano eas.json` (step 2, option A) or on GitHub in the
   phone browser. If you edit it on GitHub, run `git pull` in
   `~/Sanadgame/mobile` before the build.

### What this free setup does

| Item | Value |
|---|---|
| Sign-in code | Shown on the OTP screen in the app (`OTP_DEV_MODE=true`), no SMS is sent. |
| Demo users | `+213555000001` Amina, `+213555000002` Yacine, `+213555000003` Sara. You can also use your own number. |
| Database | Render free PostgreSQL, 1 GB, **expires 30 days after creation**. |
| Sleeping | Free service sleeps after 15 minutes without traffic. The next request takes about 1 minute to wake it. |
| Redis | Not used. The backend keeps presence and rate limits in memory (one instance). |
| Uploaded media | Stored on the service disk and **lost on each restart/redeploy**. Use S3/R2 storage later to keep photos. |
| Good to know | First load after a sleep can show a network error in the app; wait 1 minute, then try again. |

---

## Step 2 — Build the Android APK with EAS

The build runs on Expo servers. You need a free Expo account: create one at
<https://expo.dev> in the phone browser.

### Option A — Termux app on the phone (recommended)

1. Install **Termux** from F-Droid: <https://f-droid.org/packages/com.termux/>
   (do not use the old Play Store version), then open it.
2. Copy and paste these commands one block at a time:

   ```bash
   pkg update -y && pkg upgrade -y
   pkg install -y nodejs-lts git
   npm install -g eas-cli
   ```

3. Download the code (branch `chat-app`) and install dependencies:

   ```bash
   cd ~
   git clone -b chat-app https://github.com/sanadzerguin12580/Sanadgame.git
   cd Sanadgame/shared && npm install && npm run build
   cd ../mobile && npm install
   ```

   If the folder `~/Sanadgame` already exists, update it instead:

   ```bash
   cd ~/Sanadgame && git fetch origin && git checkout chat-app && git pull
   ```

   If `git clone` asks for a password: make the GitHub repository public, or
   use a GitHub personal access token as the password.

4. Check the backend URL in the APK settings. Open `eas.json` and make sure
   `build.preview.env.EXPO_PUBLIC_API_URL` is your real Render URL
   (`https://wasl-backend-bk0z.onrender.com`, or the URL from step 1):

   ```bash
   nano eas.json
   ```

   Edit, then save with `Ctrl+O`, `Enter`, and exit with `Ctrl+X`.

5. Log in to Expo and link the project:

   ```bash
   npx eas-cli login
   npx eas-cli init
   ```

   - `login`: type the email and password of your expo.dev account.
   - `init`: accept your account and say **yes** to create the project.
     It writes `extra.eas.projectId` into `app.json`.

6. Start the APK build:

   ```bash
   npx eas-cli build --platform android --profile preview
   ```

   - On the first build EAS asks **"Generate a new Android Keystore?"**.
     Answer **yes**. EAS creates it and keeps it safe for future builds.
   - The build takes about 10–20 minutes on Expo servers. You can close
     Termux; the build continues.
   - At the end, the build page on <https://expo.dev> shows a **download
     link and a QR code** for the APK. You also get an email when it is ready.

7. On the phone, open the APK link (or scan the QR code), download the APK,
   allow **"Install unknown apps"** for the browser, and install it.

The app name on the phone is **Wasl**. The Android package is
`com.waslchat.app`.

### Option B — GitHub Codespaces in the browser (no app install)

1. Open the repository on GitHub. Tap the branch dropdown and choose
   **`chat-app`**. Then tap the green **Code** button → **Codespaces** →
   **Create codespace on chat-app**.
2. When the editor opens, tap the menu → **Terminal** → **New Terminal**.
3. Check the Node version with `node -v`. It must be 20 or higher; if it is
   not, run `nvm install 22 && nvm use 22`.
4. Run:

   ```bash
   npm install -g eas-cli
   cd shared && npm install && npm run build
   cd ../mobile && npm install
   npx eas-cli login
   npx eas-cli init
   npx eas-cli build --platform android --profile preview
   ```

   The repo folder in Codespaces is `/workspaces/Sanadgame`. EAS uploads the
   files in this folder, so the APK is built from the `chat-app` branch.
   Before you run the build, check `git branch` shows `chat-app`.
5. Open the build link on <https://expo.dev> on your phone and install the
   APK as in option A.

---

## Step 3 — Test the app on the phone

1. Open **Wasl**.
2. Enter a phone number (for example the demo number `+213555000001`) and
   tap to continue.
3. The OTP screen shows the 6-digit code under the input (test mode). Type
   it and continue.
4. Set your name and start testing: chats, messages, photos, stickers,
   stories, notes, settings (language, theme).
5. For two-user tests, install the same APK on a second phone (or use the
   Expo web build on a computer later) and sign in with another number.
   Calls and push need a second device and are not part of this test setup.

### Common problems

| Problem | Fix |
|---|---|
| "Network error" on sign-in | Open `https://<your-render-url>/health` in the phone browser first. A sleeping service takes about 1 minute to wake. |
| "Network error" continues | Check that `EXPO_PUBLIC_API_URL` in `mobile/eas.json` (preview profile) is the exact Render URL with `https://` and no trailing slash, then rebuild the APK. |
| Login code never arrives | In this test setup no SMS is sent. The code is shown on the OTP screen. If it is not shown, the backend is not running in test mode — check `OTP_DEV_MODE=true` on Render. |
| Photos disappear after some time | The free service disk is temporary. Configure S3/R2 storage to keep media (see `docs/DEPLOYMENT.md`). |
| App shows old data or the database is gone after ~30 days | The Render free database expired. Move to a free Neon PostgreSQL database and change `DATABASE_URL` on Render (see `docs/DEPLOYMENT.md`). |

---

## App id

The id is now `com.waslchat.app` (Android `android.package` and iOS
`ios.bundleIdentifier` in `mobile/app.json`). The Maestro E2E flows use the
same id.

The id must be unique on Google Play and can never change after the first
store release. If you own a domain (for example `yourname.com`), change it to
a reverse-domain id such as `com.yourname.wasl` before publishing.

## Before real users (not for this test)

This guide is for testing only. For production you need: `NODE_ENV=production`,
a real SMS provider (Twilio or Vonage), a proper 64-hex `ENCRYPTION_KEY`,
S3/R2 media storage, a paid always-on server and database, FCM push keys, and
a TURN server for calls. See [DEPLOYMENT.md](DEPLOYMENT.md).
