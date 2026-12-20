# Manual QA checklist

Use this checklist before a release. Set up two devices (or one device + one emulator) with different phone numbers. Unless stated, run the flows with the app in **Arabic**, then repeat the smoke items in **English** and **French**.

Legend: 📱 = mobile app · 🖥️ = backend · 👥 = needs two users/devices

## 0. Environment

- [ ] 🖥️ `docker compose up -d --build` starts postgres, redis, minio, minio-init and backend; `curl http://localhost:4000/health` returns `{"status":"ok"}`.
- [ ] 🖥️ Swagger UI opens at `/api/docs` and lists every route.
- [ ] 🖥️ Logs show the demo seed ran (when `SEED_ON_START=true`) and no error stack traces.
- [ ] 📱 A development build is installed (needed for calls and push). Expo Go is enough for chats/media/stories/notes.
- [ ] 📱 `EXPO_PUBLIC_API_URL` points to an address the device can reach; the app shows the login screen, not a network error.

## 1. Authentication

- [ ] 📱 Default country is Algeria (+213); the country picker lists the supported countries and the flag/code updates.
- [ ] 📱 Invalid phone (too short) keeps the Continue button disabled.
- [ ] 📱 Requesting a code shows the OTP screen with a countdown to resend; "Resend" is disabled until the cooldown ends.
- [ ] 📱 With `OTP_DEV_MODE=true`, the code appears on the screen; entering it logs in.
- [ ] 📱 Wrong code shows an inline error and clears the field; after 5 wrong attempts the code is rejected until a new one is requested.
- [ ] 📱 First login goes to the profile screen: name is required, avatar can be picked from the gallery or camera, "Finish" saves and lands on Chats.
- [ ] 📱 Second login with the same number skips the profile screen.
- [ ] 📱 Killing and reopening the app keeps the session (no login screen).
- [ ] 📱 Settings → Log out returns to the phone screen; reopening shows the login screen.
- [ ] 📱 Settings → Delete account asks for confirmation, then returns to login; logging in again creates a fresh profile.
- [ ] 🖥️ `OTP_DEV_MODE=false` + console SMS provider (dev only): the API still returns 200 but no `devCode`; the code is printed in the backend log.
- [ ] 🖥️ 11 requests for the same phone within an hour return `429 RATE_LIMITED`.

## 2. Chats and messages 👥

- [ ] 📱 New chat → search by name ("Amina") and by number; tapping a result opens the private chat.
- [ ] 📱 Send a text message: it appears instantly with a clock icon, then a single tick, then double tick when the other device is online, then blue ticks when the other user opens the chat.
- [ ] 👥 Messages appear on the other device in under a second on the same network.
- [ ] 👥 Typing indicator shows "typing…" in the chat list and in the chat header; it disappears after a few seconds or when the message is sent.
- [ ] 📱 Long-press a message: reply, forward, copy, star, edit, delete, react.
- [ ] 📱 Reply shows the quoted message above the input and inside the new bubble; tapping the quote jumps to the original message.
- [ ] 📱 Edit works within 15 minutes ("edited" label appears); after 15 minutes the Edit action is absent/rejected.
- [ ] 📱 Delete → "Delete for everyone" replaces the bubble with "This message was deleted" on both devices; "Delete for me" hides it only locally.
- [ ] 📱 Reactions: tap an emoji; the reaction appears under the bubble on both devices; adding a second emoji replaces the first; removing works.
- [ ] 📱 Forward to one and to several chats; copies appear in each target chat.
- [ ] 📱 Star a message, open Settings/Starred: the message is listed and tapping opens the chat at that message.
- [ ] 📱 In-chat search finds text messages, highlights or lists results, tapping opens the message.
- [ ] 📱 Global search (magnifier on Chats) finds chats and people.
- [ ] 📱 Emoji picker: categories, search and skin tone-less quick reactions work; selected emoji is inserted at the cursor.
- [ ] 📱 Message length limit (4096) stops input; whitespace-only messages are not sent.
- [ ] 📱 Send 60+ messages in a chat: scrolling to the top loads older pages ("Load older messages" / spinner), without duplicates.
- [ ] 👥 Presence: the other user's "online" and "last seen" text updates in the chat header.

## 3. Private chat settings and privacy 👥

- [ ] 📱 Pin a chat: it moves to the top section in the chat list.
- [ ] 📱 Archive a chat: it disappears from the main list and appears in Archived; unarchiving restores it.
- [ ] 📱 Mute a chat (8 h / 1 week / forever): a mute icon shows in the list; new messages in the muted chat do not show an unread badge count (or show the muted style).
- [ ] 📱 Unread counter appears on the Chats tab and on the chat row; opening the chat clears it.
- [ ] 📱 Swipe/long-press actions in the chat list (pin, mute, archive, delete) work and update the list.
- [ ] 👥 Block a user from their profile or chat: sending to them fails with "blocked" feedback; the blocked list in Privacy shows them; unblock restores messaging.
- [ ] 👥 Report a user with each reason: success toast, no crash; repeated reports are rate limited.
- [ ] 📱 Privacy → Last seen: set "Nobody" on device A, open the chat on device B — presence is hidden. "Contacts" shows it only to users who saved A's number.
- [ ] 📱 Privacy → Read receipts off: device B no longer sees blue ticks for A's reads.
- [ ] 📱 Profile: change name and bio, change avatar from gallery/camera; the other device updates the name/avatar in the chat list and header.

## 4. Groups 👥

- [ ] 📱 New group: pick 2+ members, set name and optional photo, create; all members receive the group (`chat:new`) and see it in their list.
- [ ] 📱 Group info: member list with roles, add members, promote/demote admin, remove member.
- [ ] 📱 Non-admin cannot see/perform admin actions (admin routes return 403 if called directly).
- [ ] 📱 Leave the group from a non-admin member: the group disappears from their list, remaining members see a system message / updated member count.
- [ ] 📱 Ticks in a group turn blue only when all other members have read the message.
- [ ] 📱 Group typing indicator shows the typing member's name.
- [ ] 📱 Group description/name edit (admin) is reflected on all devices.

## 5. Media 👥

- [ ] 📱 Photo: pick from gallery, crop/preview if offered, send; upload progress is shown; the image appears with caption support; the receiver can open it full-screen and pinch-zoom, and sees the caption.
- [ ] 📱 Camera photo: permission is requested on first use; denial shows an explanatory message; allowing works.
- [ ] 📱 Video: record or pick a video (≤ 1 minute in the picker), send; receiver plays it full screen with sound and controls.
- [ ] 📱 Voice note: press and hold the mic to record, slide/release to send; waveform and duration show; playback plays the audio and progress moves; releasing outside cancels. Microphone denial shows a message.
- [ ] 📱 Document: pick a PDF/DOCX/ZIP, send with optional text; receiver opens it in the system viewer or downloads it.
- [ ] 📱 Location: allow location, pick on the map, send; the receiver sees the map preview and can open it in the maps app. Denying location shows a message.
- [ ] 📱 Contact: pick from device contacts, send; the receiver sees name and phone.
- [ ] 📱 Attaching an unsupported file type (e.g. `.exe`, `.apk`) is refused by the picker or shows an error from the server.
- [ ] 📱 Media tab in chat info shows all shared images/videos/documents, grouped, and tapping opens the viewer.
- [ ] 🖥️ `GET /api/media/:id` without a token returns 401; with a token returns 302 to a signed URL that expires after `MEDIA_URL_TTL_SECONDS`.
- [ ] 📱 Delete a photo locally or for everyone: the receiver's bubble is updated/tombstoned; deleted-for-everyone media is no longer listed in the Media tab.

## 6. GIFs and stickers 👥

- [ ] 📱 With `GIF_PROVIDER=none`: the GIF tab shows "not configured" and does not crash.
- [ ] 📱 With a Tenor/GIPHY key: search returns results, tapping one downloads it and sends it as an image message that the receiver sees animated.
- [ ] 📱 Sticker picker: built-in emoji packs load, search filters stickers, recent stickers appear first after use.
- [ ] 📱 Send a built-in sticker: it appears large without a bubble background on both devices.
- [ ] 📱 Sticker creator: pick a photo, preview, name it, save to My stickers; it appears in the picker.
- [ ] 📱 Long-press a custom sticker → delete: it is removed; if it was sent in a chat the message remains visible or shows a fallback.
- [ ] 📱 Favourite/unfavourite a sticker; favourites filter works.
- [ ] 📱 Send a sticker as a reply: the reply quote appears above the sticker.

## 7. Stories

- [ ] 📱 Stories tab lists "My status" with an Add button and contacts' stories with unseen (coloured) rings.
- [ ] 📱 Create a text status: type text, pick background colour and font, preview, publish with privacy "All contacts".
- [ ] 📱 Create a photo or video status (video ≤ 30 s; a longer video is rejected with a clear message).
- [ ] 📱 Own story opens in the viewer with the "who viewed" eye counter; the viewer list shows names and times.
- [ ] 👥 A contact's story appears on the other device; opening it advances segments by tap, pauses on long press, closes at the end; the author sees the view count increase.
- [ ] 📱 Privacy "Selected contacts": only chosen contacts see the story. "Only me": nobody else sees it.
- [ ] 📱 Reply to a story with text: a private chat opens (or is reused) and the reply arrives as a message quoting the story.
- [ ] 📱 Delete own story: it disappears from own and others' lists (after refresh/push).
- [ ] 🖥️ A story older than 24 h disappears from `GET /api/stories`; the cleanup job deletes its media.
- [ ] 📱 A story with text over 700 characters is rejected by the input limit.

## 8. Notes

- [ ] 📱 Create a note with a title, a text block, an image and a voice block; save; it appears in the Notes list with a preview and date.
- [ ] 📱 Pin a note: it moves to the top with a pin marker; unpin works.
- [ ] 📱 Edit an existing note and add blocks; changes persist after reopening the app.
- [ ] 📱 Delete a note: confirmation, then removed from the list.
- [ ] 📱 Search notes by title or text; clear search shows all notes again.
- [ ] 📱 Share a note into a chat: the chat receives a formatted text message with the title and text blocks.
- [ ] 🖥️ Another user cannot open, edit or delete your note (`404`).

## 9. Calls 👥 (development build required)

- [ ] 📱 From a private chat, tap the voice call button: the outgoing call screen opens, "Ringing…" is shown, and the callee's device shows the incoming call screen (and rings/vibrates, with a notification when backgrounded).
- [ ] 📱 Callee accepts: both sides connect, the duration timer runs, audio flows both ways.
- [ ] 📱 Callee declines: the caller returns to the chat with a "declined" notice.
- [ ] 📱 Caller hangs up during ringing: the callee's incoming screen closes ("cancelled/missed").
- [ ] 📱 No answer for 45 seconds: both sides end with a missed call; the call appears in the Calls tab as missed (red).
- [ ] 📱 Video call: the local preview is shown (mirrored), the remote video fills the screen after accept; camera toggle and camera switch work; the other side sees the changes.
- [ ] 📱 Mute toggles the microphone icon and the other side no longer hears audio.
- [ ] 📱 Speaker toggle switches audio routing (verify on a real device; not all Android devices expose it).
- [ ] 📱 Incoming call while the app is in the background: the push notification arrives; tapping it opens the call if it is still ringing.
- [ ] 📱 Call from a blocked user is not delivered; blocked user sees an error.
- [ ] 📱 Calls tab lists recent calls with direction, type, time and duration; tapping an entry starts a new call of the same type.
- [ ] 📱 After a call ends, the camera/microphone indicators stop; starting another call works without restarting the app.
- [ ] 📱 On a network without TURN, confirm the documented limitation: calls may fail to connect (check the "connecting" state) — add TURN credentials to `ICE_CONFIG` and repeat.

## 10. Notifications and settings

- [ ] 📱 Settings → Notifications: toggles for push, previews, stories and groups persist and affect the payloads (preview text missing when previews are off).
- [ ] 📱 With FCM configured: a message received while the app is in the background/killed shows a notification; tapping it opens the right chat.
- [ ] 📱 A muted chat does not produce a push (or does not make a sound, per design).
- [ ] 📱 Foreground: an in-app notification or banner shows for messages from other chats; opening the chat clears it.
- [ ] 📱 Appearance: System / Light / Dark switches immediately; Arabic / English / French switches texts and layout immediately without an app reload.
- [ ] 📱 Switch to English: the whole UI flips to LTR (headers, bubbles, input row, settings rows). Switch back to Arabic: RTL restored.
- [ ] 📱 Language survives an app restart.
- [ ] 📱 Settings → Profile opens the editable profile; Blocked opens the blocked list; About shows the version.

## 11. Offline behaviour

- [ ] 📱 Enable airplane mode, open a chat with cached messages, send 3 text messages: they appear with a clock/pending indicator and stay marked as pending.
- [ ] 📱 Turn the network back on: the messages send automatically in order and get delivery ticks; no duplicates appear on either device.
- [ ] 📱 While offline, attach a photo: the upload fails with a clear message and the message is not left in a broken state (retry available).
- [ ] 📱 Kill and reopen the app while messages are still pending: the outbox is preserved and flushed when online.
- [ ] 📱 Offline: opening a chat that was never loaded shows an empty state or cached data with a loading/error message; the app does not crash.
- [ ] 📱 Server down (stop backend): requests show an error message, the UI stays responsive; after restarting the backend and reopening the app, data loads.
- [ ] 📱 Revoke the session server-side (log out all devices from another device): the next request triggers a refresh failure and returns the app to the login screen.

## 12. Security and robustness

- [ ] 🖥️ Any authenticated route without `Authorization` returns 401.
- [ ] 🖥️ Accessing a chat, message, media, story or note of another user returns 404/403.
- [ ] 🖥️ Socket connect without a token or with a bad token is rejected; events for chats you are not a member of fail with `FORBIDDEN`/`NOT_FOUND`.
- [ ] 🖥️ Uploading a `.exe` renamed to `.jpg`, or a 60 MB image, is rejected (`UNSUPPORTED_MEDIA` / `UPLOAD_TOO_LARGE`).
- [ ] 🖥️ Invalid JSON / missing fields return `400 VALIDATION_ERROR` with `details`, never a 500.
- [ ] 📱 Sending very long text, 100 emojis or RTL/LTR mixed text renders without layout breakage.
- [ ] 📱 A contact name with special characters (quotes, `%`, emoji) displays correctly in lists, headers and notifications.
- [ ] 📱 Rapidly tapping Send does not send duplicates (`clientId` idempotency).
- [ ] 📱 Force-closing the app during an upload does not corrupt the local database; reopening works.

## 13. Performance and device coverage

- [ ] 📱 Cold start to chat list is under 3 seconds with a seeded account.
- [ ] 📱 A chat with 1,000+ messages scrolls smoothly; pagination does not load all pages at once.
- [ ] 📱 Memory stays stable while scrolling a media-heavy gallery and viewing several large photos.
- [ ] 📱 Test on at least one small screen (e.g. 5.5"), one large screen, one Android 10-class device and the latest Android version; check the keyboard does not cover the message input.
- [ ] 📱 Test on iOS (if in scope) for permissions, pickers, keyboard insets and call audio.
- [ ] 📱 Rotating the device / resizing does not lose the typed message or break the chat layout.

## 14. Accessibility and localisation

- [ ] 📱 TalkBack/VoiceOver reads the main controls (buttons have accessibility labels; icon-only buttons are announced).
- [ ] 📱 Text scales with the system font size without clipping key buttons.
- [ ] 📱 All three languages have no visible untranslated keys or English leftovers in Arabic/French screens (run the app in each language over sections 1–10 quickly).
- [ ] 📱 In Arabic, dates/times and numbers use the expected digits and direction; chat bubbles align correctly (own messages on the right in RTL).
