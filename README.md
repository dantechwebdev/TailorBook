# TailorBook 🪡

> A digital customer record book and job tracker for tailors and fashion designers.

TailorBook replaces the physical notebook: customers, measurements, jobs,
delivery dates, balances and reminders — **completely offline, on the
tailor's phone**. No account, no internet, no subscription in this version.

## Status: Offline v1 (pilot)

Working today:

- **Customers** — register, search, call/WhatsApp, job history, measurements
- **Jobs** — 7-step New Order flow, status pipeline
  (Pending → Cutting → Sewing → Finishing → Ready → Delivered), photos,
  price/deposit/balance
- **Measurements** — templates (Senator, Agbada, Suit, Gown, Shirt, Trouser),
  copy-from-previous
- **Financials** — revenue, collected, outstanding balances
- **Schedule + local reminders** — delivery reminders on-device at 8:00 AM
  (7d/3d/1d before + delivery day, daily 9:00 AM while overdue), with a
  notification health check + 10-second test in Account → Notifications
- **Scratch pad** — quick notes with reminders
- **Backup & restore** — export the full record book (customers, jobs,
  measurements, notes, settings **and photos**) to one file you keep
  (WhatsApp to yourself, Drive, email), restore it on any phone.
  Home shows when you last backed up. **Your records live only on the
  phone until you export that file — back up regularly.**

Not in this version (code exists in the repo but is not reachable in the
app, on purpose — no dead ends): cloud account/sync, TailorStudio AI,
Pro subscription/payments. The `server/` folder is an AI gateway skeleton
for a future version; the offline app does not use it.

Known limits: Expo SDK 51 (a Play Store release needs an SDK upgrade
first), single record book per phone, no app PIN lock yet.

## Tech stack

| Layer | Technology |
|---|---|
| Framework | React Native (Expo SDK 51) |
| Language | TypeScript |
| State | Zustand |
| Database | expo-sqlite (on-device SQLite) |
| Notifications | expo-notifications (local) |
| Navigation | React Navigation (Drawer + Tabs + Stacks) |
| Backup | expo-file-system + expo-sharing + expo-document-picker |

## Develop

Prerequisites: Node.js 20+, npm. (Expo Go from the store no longer opens
SDK 51 projects — use a development/preview build on a real device, or
the web preview for UI work.)

```bash
npm ci               # clean install from the public npm registry
npm run typecheck    # TypeScript, app
npm test             # money, job-status, backup-format and notification-logic tests
npx expo start       # dev server
```

Server (future AI gateway, not used by the offline app):

```bash
cd server && npm ci && npm run typecheck && npm test
```

CI (`.github/workflows/ci.yml`) runs install + typecheck + tests for both
app and server on every push to `main`.

## Build a pilot APK (Android, direct install)

You need a free Expo account (expo.dev). One-time:

```bash
npm install -g eas-cli
eas login
```

Then, from this folder:

```bash
eas build --platform android --profile preview
```

EAS returns a download link for an installable `.apk` (profile `preview`
in `eas.json` is set to `buildType: apk`, package `com.tailorbook.app`).
Send that file/link to pilot tailors; they install it directly (Android
will ask to allow installs from that source once).

Real-device pilot checklist:

1. Install the APK, finish onboarding.
2. Add a customer, create a job with a photo and a delivery date tomorrow.
3. Account → Notifications: permission shows **allowed**, tap
   **Send test notification**, lock the phone — it must arrive in ~10s
   with sound. On Android also tap **Allow exact timing
   (Alarms & reminders)** and allow it, or Android may deliver reminders
   late. Then confirm a real job reminder fires, reboot the phone, and
   confirm reminders still fire (the app re-checks its schedule on every
   launch and when returning from system settings).
4. Home → **Back up now**, save the file to Drive/WhatsApp-to-self.
5. Uninstall, reinstall, finish onboarding, then
   Account → Backup & Restore → **Restore from backup**, pick the file.
6. Confirm customer, job, balance and photo are all back.

## Privacy

Everything is stored on the device; there is no account, analytics or
tracking in this version. The backup file contains the full record book —
whoever holds it can read it, so keep it private. The app explains this
in Account → Privacy.
