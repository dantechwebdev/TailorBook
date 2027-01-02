# TailorBook — Engineering Truth

*The single source of truth for what is built, what is live, what is not, and
what to watch. Aspirational items are labelled as such — never read this file
as claiming they are live. Last updated 1 January 2027.*

## 1. Three frontiers

| Frontier | What | Where | State |
|---|---|---|---|
| Product | Android app (Expo SDK 58, RN 0.88, target API 36) | this repo, `src/` | v1.0.7 / versionCode 8; APK via EAS preview profile |
| Cloud service | Accounts, sync drain, AI Studio gateway, gallery feed, flags, app-update, audit | `worker/` on Cloudflare Workers | Deployed at `https://tailorbook-studio.draymond754.workers.dev` |
| Owner console | Admin-only CMS at `/admin` | `worker/src/consolePage.js` + `console.js` | Live; same admin token as gallery |

Privacy boundary (tested): console sees account/usage metadata only, never
tailors' customer records.

## 2. Product architecture

- Navigation: drawer (Home/Jobs/Customers/Schedule/Alerts tabs inside;
  Money, Scratch Pad, AI Studio, Account, Help, Privacy in drawer).
- State: Zustand store over SQLite (`expo-sqlite`); web build uses a parity
  layer for screenshots/preview only — not a product surface.
- Tables: customers, measurements, jobs, notifications, settings,
  job_reminders, scratch_notes, job_images, studio_concepts,
  studio_chat_messages, studio_chat_threads, sync_outbox.
- Sync-ready groundwork: UUIDv7 new IDs, soft deletes/tombstones,
  transactional outbox, media content-hash keys, backup v1/v2 round-trip.
- Photos copied to permanent app storage; backup embeds photos base64.
- Motion: code-only SVG craft animations (needle, scissors, hanger,
  thumbs-up, tape, coins), 220–300ms ease-out, reduced-motion respected.
- UI rules: UI/UX Pro Max skill reread before UI work; plain language guard
  test; SVG icons only; ≥44pt targets; explanations live in Help FAQ, not on
  screens (copy-guard test).

## 3. Jobs & alerts model (core promise)

- No stage timeline. Job = registered date + delivery **datetime** +
  delivery type. THE display state is Pending/Finished/Delivered via
  jobDisplayState (legacy stages fold to Pending, internal Ready shows
  Finished), controlled only in JobDetail's segmented control; Jobs list,
  dashboard, customers, schedule, money, search and filters display only.
  Alerts (daily/boost/custom) fire for Pending only.
- **One daily morning alert**: pending jobs in delivery order, popup top 3 +
  "+N more", body tap → Jobs. Top-3 **action buttons** (customer names) →
  Jobs with that job expanded, via expo-notifications categories refreshed on
  each schedule. Boosted single-job alert opens that job.
- **Boost**: per-job frequency for that day only; resets next day.
- Daily alert toggle, pause 2/3/7 days, morning time, quiet hours,
  non-working-day exemption; explicit boosts fire during pause/off-days.
- Channel `job-alerts-v2` MAX importance (heads-up/sound/vibration); exact
  alarm deep link (SCHEDULE_EXACT_ALARM, not USE_EXACT_ALARM); OS read-back
  verification; reconcile on launch/foreground; scheduled 14 days ahead.
- Known limit: no true Android InboxStyle per-line tap in Expo stack; action
  buttons are the per-job tap. Native module rejected (SDK-upgrade upkeep).
  Categories are dynamic (hashed from top job ids+labels, re-registered each
  reconcile, stale deleted); unsupported/web falls back to plain digest with
  no dead buttons. Bundle delta ≈ +3–4KB gzipped, no new deps.
- AI Studio approve/share: exactly one approved design per job
  (`job_images.isApproved/approvedAt`, additive migration, legacy backfill,
  backup + outbox included). Share via native sheet with prepared permanent
  image file (mime/extension corrected, exists checked); wa.me cannot attach
  images and WhatsApp-only forcing needs native intent — sheet target is the
  honest route. Android caption shown selectable pre-share; iOS carries
  picture+message.

## 4. Cloud service truth

- Auth: **pilot is Google-only** (zero-spend decision 2027-01-02):
  Google OAuth (ID-token JWKS verify), JWT 1h + rotating refresh with reuse
  revocation, account deletion, export. `GOOGLE_ONLY_PILOT=true` in
  `wrangler.toml` refuses email/password routes server-side; the app
  offers only "Continue with Google". Email+password code (PBKDF2 600k,
  emailed 6-digit verification) remains for a later phase. Pilot setup
  needs only `AUTH_SECRET` (set) + `GOOGLE_CLIENT_ID` — no Resend key,
  no verified domain (exact clicks: `worker/docs/cloud-setup.md`).
  No SMS verification (decision: cost + SIM-swap).
- Sync: push/pull last-write-wins + record history in D1; outbox drains on
  sign-in. **No cloud pull restore to a second phone yet** — another-phone /
  staff locks must stay honest until pull ships. Photo binary sync pending R2.
- AI Studio gateway: device auto-registration (hashed pass), caps global
  80/day, per-device 24/day (UTC), exact D1 counters dual-written (KV was
  eventually-consistent and undercounted — guardrail lesson). Image model
  `@cf/black-forest-labs/flux-2-klein-4b`; refiner llama-3.1-8b-fp8-fast +
  gpt-oss-20b fallback; Nigerian/modern glossary validator; PII rejected.
- Gallery feed: 97 approved designs (47 native + 50 modern), rights-gated,
  D1 metadata, images on KV fallback until R2 enabled (config-only switch in
  `wrangler.toml`). Admin token set by owner as Worker secret; never in chat.
- Console: Overview / Tailors (suspend, plan, cohort, nudge) / AI Studio
  feed / Announcements / App-update control / Feature flags / Audit / Usage
  with free-tier hard-stop table. Real data only, honest empty states.
- Free-tier guardrails: caps everywhere, no surprise bills; inference is the
  binding cost when scaling. Pilot cohort flag default.

## 5. Bundle & size

- APK ~76–80 MB (all ABIs). JS bundle growth tracked per phase; animations
  code-only SVG; onboarding heroes 398KB total; console is web, not in APK.
- Budget rule: flag JS growth >5% or APK >2MB per phase; cut before shipping.
- Snapshot-push limit: GitHub connector pushes text only — icon PNGs and
  onboarding hero JPGs live locally + in APK, not yet on remote. Binary-capable
  push still owed. CI workflow files blocked (GitHub App lacks workflows
  permission); preserved on local branch `local/ci-workflows`.

## 6. SDK & store path

- Expo SDK ~3 releases/year; do not chase each. Forcing event: Play target
  **Android 16 / API 36** (required since 31 Aug 2026). One solid SDK upgrade
  before Play submission, then yearly with Play target bumps.
- Play: $25 developer account (owner), AAB, 12 testers × 14 days closed test
  (personal accounts post-Nov-2023), privacy policy public URL, data-safety
  matching binary, exact-alarm declaration, AI-content disclosure + report.
- Security hardening queue: retire exposed pilot token, Play Integrity,
  encrypted backups, R8 obfuscation, dependency audit, secret scanning.

## 7. Known gaps / watch list (moving parts)

P0 audit 2027-01-01 (`tailorbook-workflow-audit-2027-01-01.md` in goals
files): mid-job measurement mismatch, scratch autosave lag, unsaved-guard,
design-note phoneless/₦0, currency honoured — fixed in the pass that added
this doc; verify in git history.
Still open: cloud pull/second phone, staff permissions, forgot-password,
photo sync (R2), billing (Play Billing in-app; Paystack only tailor→customer),
duplicate-customer check, measurement duplication per job, Schedule/Alerts
tab value, Money record-payment/history, onboarding resume, draft persistence.
Watch: Workers AI free neurons/day shared cap; KV→D1 counters; gallery thin
spots (danshiki/isiagu/double-breasted/chino); agbada volume/mermaid/gele
prompt weaknesses; OEM battery killing notifications; exact-alarm denial.

## 8. Release checklist

1. Tests + typecheck green; bundle delta reported.
2. Screenshots viewed (web render labelled as preview, not phone proof).
3. Version/versionCode bump; push snapshot (note binary exclusions).
4. EAS preview APK; verify artifact size/integrity before sharing link;
   "package bad" on phone usually = truncated download — re-download fully.
5. Phone checklist: onboarding, daily alert + name buttons, boost reset,
   Work done stops alerts, reboot alert, AI Studio job/drawer, invoice PDF,
   backup save/restore.
6. Update this doc + app manual in the same pass as any behaviour change.
