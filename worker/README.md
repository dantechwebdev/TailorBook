# TailorBook Tailor Studio — pilot Worker

Cloudflare Worker that generates garment design concept samples for the
TailorBook Tailor Studio pilot, using Workers AI
`@cf/black-forest-labs/flux-2-klein-4b`.

Plain JavaScript ESM, no dependencies. The prompt is built server-side
(ghost-mannequin front view, plain light background, no people/text/logos —
a concept sample, not a sewing pattern), pilot access is by per-tailor
bearer token, and daily caps keep the pilot inside the free Workers AI
allowance.

## API

All `/v1/*` routes require `Authorization: Bearer <pilot-token>`.
CORS allows `*` for `GET, POST, OPTIONS` with `Authorization, Content-Type`
(the client is the mobile app).

### `GET /health` (no auth)

```json
{ "ok": true, "service": "tailorbook-studio", "model": "@cf/black-forest-labs/flux-2-klein-4b" }
```

### `GET /v1/credits`

```json
{
  "tailorId": "reginald",
  "usedToday": 5,
  "perTailorCap": 24,
  "remainingToday": 19,
  "globalUsedToday": 37,
  "globalCap": 80,
  "globalRemainingToday": 43,
  "resetsAt": "2027-01-01T00:00:00.000Z"
}
```

Caps are per UTC day: **80 images/day globally, 24/day per tailor**
(configurable via the `GLOBAL_DAILY_CAP` / `PER_TAILOR_DAILY_CAP` vars in
`wrangler.toml`). Counters live in KV under `usage:YYYY-MM-DD:global` and
`usage:YYYY-MM-DD:<tailorId>` with a ~2-day TTL. Only successful images
are charged. KV is eventually consistent, so concurrent requests can
briefly read stale counters — the caps are pilot guardrails, not hard
billing limits.

### `POST /v1/design`

Request:

```json
{
  "brief": {
    "outfitType": "agbada",
    "style": "modern embroidered",
    "fabric": "aso-oke",
    "colour": "deep green and gold",
    "occasion": "wedding",
    "styleMode": "premium",
    "fitLanguage": "flowing, wide sleeves",
    "notes": "embroidery on chest panel"
  },
  "referenceImages": [
    { "base64": "<base64>", "mimeType": "image/jpeg", "role": "fabric" }
  ],
  "parentImage": { "base64": "<base64>", "mimeType": "image/png" },
  "editInstruction": "make the sleeves longer",
  "count": 4,
  "aspectRatio": "3:4"
}
```

- `brief` fields are all optional strings (≤500 chars each, `notes`
  ≤1000). Customer-identifying fields (`customerName`, `name`, `phone`,
  `whatsappPhone`, `email`, `address`) are rejected with `400` — customer
  details never reach the image provider.
- `referenceImages` (optional, max 4): `role` is `outfit` or `fabric`.
- `parentImage` + `editInstruction` iterate on a previous sample: the
  prompt becomes "Edit the reference design sample: … Change only this;
  keep fabric pattern, colours, silhouette and all other details
  identical."
- Input image order sent to the model: `parentImage` first
  (`input_image_0`), then reference images, **4 total maximum**.
  Each image: `image/jpeg|png|webp`, ≤ ~1.5 MB decoded. The model
  requires every input image to be **smaller than 512×512** — the app
  must resize before sending.
- `count`: 1–4, default 4. `aspectRatio`: `3:4` (768×1024, default),
  `1:1` (1024×1024), `4:3` (1024×768), `9:16` (576×1024),
  `16:9` (1024×576).

Response `200`:

```json
{
  "images": [{ "base64": "<base64>", "mimeType": "image/png" }],
  "prompt": "<the exact prompt used>",
  "credits": { "...": "same shape as GET /v1/credits, after charging" }
}
```

If fewer credits remain than `count`, only the remaining number is
generated and the response carries `"partial": true` (also set when some
generations fail, with `"failures": <n>`). Only successful images are
charged.

Errors (all `{ "error": "...", "message": "..." }`):

| Status | `error`            | When                                                                 |
| ------ | ------------------ | -------------------------------------------------------------------- |
| 400    | `validation`       | Bad body, PII field, oversized/invalid image, bad count/aspect/etc.  |
| 401    | `unauthorized`     | Missing or unknown pilot token.                                      |
| 429    | `daily_limit`      | No credits left today. Body also has `resetsAt` and `credits`.       |
| 502    | `provider_failure` | Every generation failed. Nothing is charged.                         |

## Model notes (verified against Cloudflare docs)

- `@cf/black-forest-labs/flux-2-klein-4b`: multipart form input is
  required even for text-only prompts; reference images are binary
  `input_image_0` … `input_image_3` (max 4, each < 512×512);
  `prompt` / `width` / `height` / `seed` / `guidance` are supported;
  steps are fixed at 4 (distilled model).
- Binding call: `env.AI.run(model, { multipart: { body, contentType } })`,
  where `body`/`contentType` come from serializing a `FormData` through
  `new Response(form)`.
- Documented output shape is `{ image: "<base64 string>" }`. The Worker
  also accepts binary (`ArrayBuffer`/`Uint8Array`/`Blob`/stream) and
  REST-envelope shapes defensively, and sniffs the real MIME type from
  the image bytes.

## Deploy

Prerequisites: a Cloudflare account with Workers AI enabled, and
`npx wrangler login` done once.

```bash
cd worker

# 1. Create the KV namespace for usage counters, then paste the printed
#    id into wrangler.toml (replace REPLACE_WITH_KV_NAMESPACE_ID).
npx wrangler kv namespace create STUDIO_KV

# 2. Set the pilot tokens secret (see format below). Wrangler prompts
#    for the value; it is never committed to the repo.
npx wrangler secret put PILOT_TOKENS

# 3. Deploy.
npx wrangler deploy
```

`PILOT_TOKENS` format — comma-separated `token:tailorId` pairs, one per
pilot tailor:

```
< long-random-token-for-reginald >:reginald,< long-random-token-for-tailor-2 >:tailorId2
```

Generate each token with a password generator (32+ random characters),
give each tailor only their own token, and rotate/revoke by updating the
secret (`npx wrangler secret put PILOT_TOKENS` again) — removing a pair
revokes that tailor immediately on the next request.

### Deploying via the Cloudflare API instead of wrangler

Upload the script with a multipart `PUT` to
`/accounts/{account_id}/workers/scripts/tailorbook-studio`, with the
script as the `index.js` part (`application/javascript+module`) and a
`metadata` part declaring `main_module: "index.js"` and bindings:
`{ "type": "ai", "name": "AI" }`,
`{ "type": "kv_namespace", "name": "STUDIO_KV", "namespace_id": "<id>" }`,
`{ "type": "plain_text", "name": "GLOBAL_DAILY_CAP", "text": "80" }`,
`{ "type": "plain_text", "name": "PER_TAILOR_DAILY_CAP", "text": "24" }`,
and `{ "type": "secret_text", "name": "PILOT_TOKENS", "text": "<value>" }`.
Then enable the `workers.dev` subdomain route for the script if it is not
already enabled.

## Try it

```bash
BASE="https://tailorbook-studio.<your-subdomain>.workers.dev"
export STUDIO_TOKEN="<your pilot token>"

curl "$BASE/health"

curl "$BASE/v1/credits" -H "Authorization: Bearer $STUDIO_TOKEN"

curl -X POST "$BASE/v1/design" \
  -H "Authorization: Bearer $STUDIO_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "brief": {
      "outfitType": "agbada",
      "fabric": "aso-oke",
      "colour": "deep green and gold",
      "occasion": "wedding"
    },
    "count": 2,
    "aspectRatio": "3:4"
  }'
```

Iteration on a previous sample (send the earlier image back as
`parentImage`, resized below 512×512):

```bash
curl -X POST "$BASE/v1/design" \
  -H "Authorization: Bearer $STUDIO_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "parentImage": { "base64": "<base64>", "mimeType": "image/png" },
    "editInstruction": "make the sleeves longer",
    "count": 2
  }'
```

## Local development & tests

```bash
cd worker
node --test          # unit tests with mocked AI + KV (no network)
npx wrangler dev     # local dev server (Workers AI calls need a logged-in account)
```

## Prompt refiner (Phase A)

`POST /v1/refine` (pilot auth) `{brief, editInstruction?}` →
`{refined:{construction,fabric,details,negatives,plainSummary}, plainSummary,
refinerUsed, cacheHit}`. `/v1/design` runs the refiner internally and adds
`refinedSummary`, `refinerUsed`, `refinerCacheHit`, `referenceUsed` to its
response (extra fields only; v1.0.3 app unaffected). Pipeline: Nigerian
glossary detection → small Workers AI text model
(`@cf/meta/llama-3.1-8b-instruct-fp8-fast`, fallback `@cf/openai/gpt-oss-20b`;
the plan's qwen3-30b/llama-3.2-3b were deprecated 2026-11-20) → deterministic
validator (style negatives, Western exception, PII scrub) → image prompt.
Any refiner failure falls back to the glossary prompt; generation never
blocks. Identical briefs are KV-cached 7 days. Metrics counters in KV:
`metrics:YYYY-MM-DD:refinements|fallbacks|cache_hits|generations`.

## Reference gallery (Phase B)

Private admin-curated Nigerian design references feeding generation.
Metadata in D1 (`tailorbook-studio-gallery`, schema `migrations/0001_gallery.sql`),
images in R2 when bound (`GALLERY_R2`) else KV fallback
(`gallery-img:gallery/<id>/reference`). R2 must first be enabled in the
Cloudflare dashboard; then create bucket `tailorbook-studio-gallery` and
uncomment the `[[r2_buckets]]` block in `wrangler.toml`.

- Admin page: `GET /admin` (token-gated API). Set the secret first:
  Cloudflare dashboard → Workers & Pages → tailorbook-studio → Settings →
  Variables and Secrets → Add → Secret `ADMIN_TOKEN` → Deploy. Until then
  admin API returns `503 setup_required` with those instructions.
- Admin API: `GET/POST /admin/api/designs`, `PATCH /admin/api/designs/:id`,
  `POST /admin/api/designs/:id/approve|retire`, `GET .../:id/image`,
  `GET /admin/api/taxonomy`. Rights status (+ source URL for licensed stock,
  consent ref for tailor-submitted) is required before approval; retire
  purges images and keeps a tombstone.
- Internal: `POST /v1/references/match`, `POST /v1/feedback`
  `{referenceId, outcome: approved|rejected|iterated}` (pilot auth).
- Retrieval: brief tags (glossary) → best approved reference by
  style/fabric/occasion/quality/feedback score → passed as style-reference
  image. Input priority (max 4): parent > fabric > gallery style > outfit.
  Response carries `referenceUsed` id only, never a URL.
- Seeding: `node scripts/seed-gallery.mjs` (own samples + licensed Pexels,
  derivative <512px; see gallery-seed manifest for rights per image).
