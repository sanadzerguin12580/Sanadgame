# End-to-end flows (Maestro)

These flows drive the real app on an emulator or a device. They need a
development build of the app (calls and push do not work in Expo Go) and a
running backend with `OTP_DEV_MODE=true` (the default in `docker-compose.yml`),
so the login flow can read the 6-digit code that the OTP screen shows.

## Setup

```bash
# 1. Backend with demo data (seed creates Amina, Yacine and Sara)
docker compose up -d --build

# 2. Build and install the app on a running emulator / connected device
cd mobile
EXPO_PUBLIC_API_URL=http://10.0.2.2:4000 npx expo run:android   # or: eas build --profile development --platform android

# 3. Install Maestro: https://maestro.mobile.dev
curl -Ls "https://get.maestro.mobile.dev" | bash

# 4. Run all flows (in the order below)
maestro test e2e/
```

The flows use the app id `com.waslchat.app`. If you change the Android package
in `app.json`, change `appId` at the top of each flow too.

## Flows

| File | Scenario |
|---|---|
| `01-login.yaml` | Phone entry, OTP verification, first-run profile setup, lands on Chats |
| `02-send-message.yaml` | Starts a private chat with a seeded user (search "Amina") and sends a text message |
| `03-send-photo.yaml` | Sends the first photo of the gallery through the attachment sheet |
| `04-story-text.yaml` | Publishes a text status and checks that it appears on "My status" |
| `05-note.yaml` | Creates a note with a title and a text block, then reopens it |
| `06-settings-language.yaml` | Switches the interface to English and back to Arabic from Appearance |

Notes:

- The flows are written to be independent of the language: they use test ids
  (`testID` / `tabBarButtonTestID`) wherever possible.
- The phone number in `01-login.yaml` uses the seeded demo number
  `+213555000001`. Change it if you use another number.
- `03-send-photo.yaml` needs at least one photo in the device gallery.
- A receive-side scenario (two devices) is described in `docs/QA_CHECKLIST.md`;
  Maestro cannot drive two devices in one flow.
