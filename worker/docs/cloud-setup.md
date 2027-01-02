# TailorBook cloud accounts, sync, console — setup guide

What this adds to the existing Studio Worker (Studio/gallery/admin/device
routes unchanged): email+password accounts with email verification codes,
Google sign-in, sessions, record sync (last-write-wins), account
export/delete, Studio device-pass linking, and a unified owner console at
`/admin` (Overview · Tailors · AI Studio feed · Announcements ·
App update · Feature flags · Audit · Usage & health). The reference-gallery admin now lives at
`/admin/gallery` and is embedded in the console's AI Studio section; both
use the same `ADMIN_TOKEN`, remembered on the owner's device only.

**Privacy boundary:** the console is administrative only. It shows account
metadata (email, plan, status, counts, timestamps) and can suspend/reactivate,
toggle plan, flag a tailor for an app-update prompt, publish announcements
and set app-update config. It never reads or shows a tailor's customer
records, jobs or measurements — there is no endpoint that returns record
payloads to the console.

**Pilot decision (2027-01-02): Google-only sign-in, zero spend.**
`GOOGLE_ONLY_PILOT = "true"` is set in `wrangler.toml`, so the Worker
refuses email/password routes server-side and the app offers only
"Continue with Google". For the pilot you therefore need only §2's
`AUTH_SECRET` (already set) and §4's Google OAuth clients — skip §3
(Resend) and any verified domain until revenue justifies them. Premium
is activated manually in the owner console after bank transfer. To
re-enable email accounts later, remove the var, redeploy, and do §3.

Everything degrades honestly until configured: cloud routes return
`503 setup_required` with plain instructions naming the missing piece;
register still stores the pending account if email sending is not set up;
the console shows real Studio/gallery numbers and an honest "not set up
yet" state for accounts. Nothing fake is ever displayed.

---

## 1. Database (nothing to do to start; optional split later)

By default the cloud tables (`users`, `sessions`, `verification_codes`,
`records`, `record_history`, `devices`, `announcements`,
`app_update_config`, `cloud_meta` — see `migrations/0002_cloud.sql`) live
in the **existing gallery D1** (`tailorbook-studio-gallery`, binding `DB`).
The schema is additive and the Worker applies it idempotently on the first
cloud/console request, so deploying the code is enough.

To apply the migration manually anyway (belt and braces):

```sh
cd worker
npx wrangler d1 execute tailorbook-studio-gallery --remote --file migrations/0002_cloud.sql
```

Optional later split into a dedicated database (do this **before** real
accounts accumulate, or copy data first):

```sh
npx wrangler d1 create tailorbook-cloud
# paste the returned database_id into the commented CLOUD_DB block in
# wrangler.toml, uncomment it, redeploy. The Worker prefers CLOUD_DB.
```

## 2. Worker secrets (AUTH_SECRET first — accounts cannot work without it)

In the Cloudflare dashboard: **Workers & Pages → tailorbook-studio →
Settings → Variables and Secrets → Add** → choose type **Secret** (not
plain text — plain variables are visible in the dashboard and in
`wrangler.toml` diffs) → name → value → **Deploy**. Repeat per secret.
Or from `worker/`: `npx wrangler secret put AUTH_SECRET` (prompts, value
never enters shell history/chat/git).

| Secret | Required for | Value |
|---|---|---|
| `AUTH_SECRET` | All account/sync routes (signs access tokens) | ≥32 random characters you generate, e.g. `openssl rand -base64 48`. Never paste it in chat. Rotating it signs everyone out and invalidates pending codes. |
| `GOOGLE_CLIENT_ID` | Google sign-in | `574148193606-shjgkc9suhnmfr168adasuni0if75dej.apps.googleusercontent.com,574148193606-05gfvqiklp8dthr3fhir56u8bm64bjb1.apps.googleusercontent.com` (Web,Android — see §4). Client IDs are not secrets, but keep the value in a Secret entry anyway. |
| `RESEND_API_KEY` | Verification-code emails | API key from §3. |

Optional plain variables: `EMAIL_FROM` (e.g. `TailorBook <hello@yourdomain>`,
must be on a Resend-verified domain), `PBKDF2_ITERATIONS` (default 600000).
**Never** set `AUTH_TEST_MODE` in production — it returns verification
codes in API responses (local tests only).

> CPU note: password hashing is PBKDF2-HMAC-SHA256 at 600,000 iterations
> (Argon2/bcrypt are unavailable in Workers). The Workers Free plan's
> 10 ms CPU limit may reject that on register/login; Workers Paid
> ($5/month) is the planned step before public launch. If you must stay
> free during testing, set `PBKDF2_ITERATIONS` lower (e.g. `100000`) and
> raise it later — the count is stored per user, so old hashes keep working.

## 3. Resend (verification-code email) — cheapest reliable option

Free tier: **3,000 emails/month, 100/day** — far beyond verification-code
volume for a long time. Paid starts at $20/month if ever needed.

1. Sign up at resend.com (free plan, no card).
2. **API Keys → Create API Key** → name `tailorbook-worker`, permission
   **Sending access** → copy the key once → save it as the Worker secret
   `RESEND_API_KEY` (§2). Never paste it in chat.
3. Until a domain is verified, mail can only be sent from
   `onboarding@resend.dev` **to your own Resend account email** — enough
   to test with your own address, not for real tailors.
4. For real tailors you need a domain you control: **Domains → Add
   Domain** (a subdomain like `mail.yourdomain` is recommended) → Resend
   shows DNS records (DKIM TXT, SPF TXT + MX on the `send` subdomain) →
   add them exactly as shown at your DNS host (if DNS is on Cloudflare,
   set any CNAME to **DNS only**, grey cloud, or verification fails) →
   back in Resend click **Verify** (minutes to a few hours).
5. Set the plain Worker variable `EMAIL_FROM` to
   `TailorBook <hello@mail.yourdomain>` and redeploy.

Without `RESEND_API_KEY`, registration still stores the pending account
and the API honestly reports `emailDelivery: "not_configured"`; the tailor
can request a fresh code later (`POST /v1/auth/resend-verification`) once
email is configured. Codes are 6 digits, hashed at rest, 10-minute expiry,
5 attempts, rate-limited per email/IP. The code is never returned by the
API (except local `AUTH_TEST_MODE`) and never logged.

## 4. Google sign-in (OAuth clients) — created 2027-01-02

Native Google sign-in (`@react-native-google-signin/google-signin`) in
the app; no browser redirect, no client secret anywhere. The app is
configured with the **Web** client ID (`EXPO_PUBLIC_GOOGLE_CLIENT_ID`,
set in `eas.json` build profiles, documented in `.env.example`), so
the ID token's audience is the Web client. The Worker verifies its
RS256 signature against Google's JWKS plus issuer/audience/expiry.

Clients (IDs are not secrets):

- **Web** (`TailorBook Web`):
  `574148193606-shjgkc9suhnmfr168adasuni0if75dej.apps.googleusercontent.com`
- **Android** (`TailorBook Android`, package `com.tailorbook.app`,
  EAS keystore SHA-1
  `17:84:02:31:FA:00:F8:41:FB:DD:89:79:A4:CF:96:3C:EB:CB:84:E1`):
  `574148193606-05gfvqiklp8dthr3fhir56u8bm64bjb1.apps.googleusercontent.com`

**Remaining owner step:** set the Worker secret `GOOGLE_CLIENT_ID`
(§2) to the comma-separated value in the §2 table (Web first, then
Android), then redeploy/restart the Worker so it takes effect. Until
then `POST /v1/auth/google` returns an honest `503 setup_required`
and `/health` reports `googleConfigured: false`.

Notes:

- While the OAuth consent screen is in "Testing", only listed test
  users can sign in. Publish it before public launch.
- Play Store builds are signed with the Play app-signing key, whose
  SHA-1 differs from the EAS keystore. At launch, create a second
  Android OAuth client with the Play SHA-1 (Play Console → Setup →
  App signing) and append its ID to `GOOGLE_CLIENT_ID`.
- iOS: no iOS OAuth client yet. `app.json` carries a placeholder
  `iosUrlScheme` (reversed Web client ID) because the config plugin
  requires one; Android is unaffected. Before any iOS build, create
  an iOS OAuth client for bundle ID `com.tailorbook.app`, replace
  `iosUrlScheme` with its reversed ID, and pass `iosClientId` in
  `GoogleSignin.configure`.
- Native module: sign-in only works in a development/EAS build, not
  Expo Go, and cannot be added by OTA update.

## 5. Owner console

Open `https://<worker>/admin` (or `/console`, which redirects). Enter the
existing `ADMIN_TOKEN` value; tick **Remember on this device** to keep it
in that browser only (same storage key as the gallery admin, so the
embedded gallery opens signed in). **Forget token** clears it.

- **Overview** — tailor accounts, active today, Studio samples today vs
  cap, signups today/7 days, premium count, approved gallery designs,
  records saved online. All real counters; honest empty/not-set-up states.
- **Tailors** — search, plan, status (active/pending/suspended), samples
  used today (via linked Studio devices), records-online count, last
  active; Detail view (devices, sessions, record counts per table —
  counts only); **Suspend/Reactivate** (suspend revokes sessions and
  blocks sign-in immediately), **Make premium/free**, **Prompt to update
  app** per tailor.
- **AI Studio content** — the existing reference-gallery admin (post, tag,
  approve, retire), embedded unchanged.
- **Announcements** — create/edit/turn off/delete in-app notices; target
  all / free plan / inactive (14+ days); start/end window; frequency cap
  (max shows per tailor, enforced by the app).
- **App update** — latest version, minimum supported version, update
  message, urgency (optional / recommended / required below minimum),
  store link. This is the app-version prompt, not premium marketing.
- **Feature flags** — turn cloud accounts, cloud sync, announcements,
  app-update prompt and gallery matching on/off for everyone (enforced
  server-side; premium billing flag exists but billing is not built).
  The app reads `GET /v1/flags`.
- **Audit** — admin actions (suspend/plan/cohort/flags/announcements/
  app-update) and auth events (register/verify/login/delete), metadata
  only.
- **Usage & health** — samples/generations/refinements/cache hits/refiner
  fallbacks today + last 7 days (exact D1 `usage_counters` preferred,
  KV guardrail counters as fallback), caps, gallery counts,
  setup-presence checks (booleans only, never values), and a free-tier
  limits table with hard-stop behaviour (used = "not measured here"
  where the console cannot know, never a fake zero).

Tailor accounts carry a **cohort** flag (`pilot` by default — the free
pilot — or `general`), shown in Tailors and toggleable per tailor.
Studio generation and refiner metrics dual-write exact D1 counters
(`usage_counters`, atomic increments) alongside the KV guardrails, so
caps/billing groundwork does not depend on eventually-consistent KV.

Console UI follows the UI/UX Pro Max skill Reginald shared, reread before
this build: SVG icons (no emoji), visible focus rings, 44px+ touch
targets, harmonized card spacing/equal stat cards, plain-language labels,
progressive disclosure (secondary tailor actions behind Options),
deep-linkable sections (`/admin#tailors`), reduced-motion respect, and
no horizontal scroll on mobile.

## 6. API summary (app-facing)

Auth: `POST /v1/auth/register {email,password}` →
`POST /v1/auth/verify {email,code,deviceId?}` → tokens;
`POST /v1/auth/resend-verification {email}`;
`POST /v1/auth/login {email,password,deviceId?}`;
`POST /v1/auth/google {idToken,deviceId?}`;
`POST /v1/auth/refresh {refreshToken}` (rotates; reuse revokes all
sessions); `POST /v1/auth/logout {refreshToken}`.
Access token = HS256 JWT, 1 h; refresh = opaque, 90 days, hashed at rest.

Account (Bearer access token): `GET /v1/account`,
`GET /v1/account/export`, `DELETE /v1/account {password?}` (hard delete:
records, history, sessions, device links, user),
`POST /v1/account/link-device {devicePass,platform?,appVersion?}`.
Signing in also links the Studio device pass when the app registers the
device (`POST /v1/register`) with the account token, so Studio metering
can follow the account. Anonymous device registration is unchanged.

Sync (Bearer): `POST /v1/sync/push {entries:[{tableName,recordId,payload,
updatedAt,deletedAt?}]}` — table allowlist (customers, measurements, jobs,
job_reminders, scratch_notes, job_images, studio_concepts,
studio_chat_messages, studio_chat_threads, settings), ≤500 entries,
≤64 KB payload each (photos sync separately later, not inside records),
last-write-wins per record, losing versions kept in `record_history`;
`GET /v1/sync/pull?since=<serverSeq>&limit=<n>` delta pull with cursor.

Prompts (auth optional): `GET /v1/announcements` (active, in-window,
targeted; anonymous sees `all` only), `GET /v1/app-update` (config, plus
`updateNudge` when signed in), `POST /v1/app-update/ack` (signed in;
clears the per-tailor update prompt).

## 7. Known gaps / next steps (not in this phase)

- No forgot-password flow yet (verification codes cover new accounts;
  password reset needs a reset-code endpoint + email — add before launch).
- No photo/media sync (R2 not enabled; record payloads exclude binaries).
- No Play Integrity attestation, staff sharing, web access, or billing;
  `plan` is owner-toggled in the console until Play Billing lands.
- Rate limits are KV fixed windows (guardrails, eventually consistent),
  same caveat as Studio counters.
- Privacy policy must be updated before accounts launch (records leave
  the phone when a tailor creates an account and syncs).
