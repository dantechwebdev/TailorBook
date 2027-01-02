// TailorBook cloud accounts + sync (Phase A backend groundwork).
//
// Extends the Studio Worker; all Studio/gallery/admin/device routes are
// untouched. Plain JavaScript ESM, no dependencies, WebCrypto only.
//
// Bindings / env:
//   env.CLOUD_DB        optional dedicated D1; falls back to env.DB (the
//                       existing gallery D1 — schema is additive there).
//                       Neither bound -> honest 503 setup_required.
//   env.STUDIO_KV       rate-limit counters (existing namespace).
//   env.AUTH_SECRET     Secret, >= 32 chars. Signs access JWTs (HS256)
//                       and peppers verification-code hashes. Unset ->
//                       every cloud route is an honest 503. Never hardcode.
//   env.GOOGLE_CLIENT_ID Secret; comma-separated audiences allowed (web
//                       client id is the ID-token audience; Android client
//                       may be listed too). Unset -> Google route 503.
//   env.RESEND_API_KEY  Secret. Unset -> register still stores the pending
//                       user and code, response says email is not set up.
//   env.EMAIL_FROM      optional var, default onboarding@resend.dev
//                       (test sender: only delivers to the Resend account
//                       owner until a domain is verified — see docs).
//   env.AUTH_TEST_MODE  'true' ONLY for local tests: register/resend
//                       responses include devVerificationCode and no email
//                       is sent. Never set in production.
//   env.GOOGLE_ONLY_PILOT 'true' for the zero-spend pilot: email/password
//                       routes (register/verify/resend/login) are refused
//                       server-side; Google sign-in is the only door. No
//                       Resend key or verified domain is needed.
//
// Password hashing: Argon2/bcrypt are unavailable in Workers (no native
// modules, WebCrypto has no memory-hard KDF), so PBKDF2-HMAC-SHA256 via
// WebCrypto at 600,000 iterations (OWASP guidance) with a 16-byte random
// salt per user. Stored as passwordHash='pbkdf2-sha256$<iters>$<b64url>'
// + salt column, so the iteration count can rise later per-user.
// PBKDF2_ITERATIONS env can override for tests / CPU tuning; note the
// Workers Free plan's 10 ms CPU limit may reject 600k iterations —
// Workers Paid ($5/mo) is the planned step before public launch.
//
// Tokens: access = HS256 JWT, 1 h. Refresh = opaque
// 'tbr1.<sessionId>.<secret>', 90 days, only its SHA-256 hash stored,
// rotated on every use; presenting an already-rotated/revoked refresh
// token revokes all of the user's sessions (reuse detection).
//
// Sync: last-write-wins per record by client updatedAt; losing versions
// are archived to record_history. Pull is by monotonic serverSeq cursor.

import { clientIpFromRequest, validateDeviceId, verifyDevicePass } from './deviceAuth.js';

export const CLOUD_SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE,
  passwordHash TEXT, salt TEXT, emailVerifiedAt TEXT,
  googleSub TEXT UNIQUE, plan TEXT NOT NULL DEFAULT 'free',
  displayName TEXT, createdAt TEXT NOT NULL, lastActiveAt TEXT,
  suspendedAt TEXT, updateNudgeAt TEXT,
  cohort TEXT NOT NULL DEFAULT 'pilot', deletedAt TEXT
);
CREATE INDEX IF NOT EXISTS idx_users_google_sub ON users(googleSub);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY, userId TEXT NOT NULL, refreshHash TEXT NOT NULL,
  deviceId TEXT, createdAt TEXT NOT NULL, expiresAt TEXT NOT NULL,
  revokedAt TEXT, lastUsedAt TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(userId);
CREATE INDEX IF NOT EXISTS idx_sessions_refresh ON sessions(refreshHash);
CREATE TABLE IF NOT EXISTS verification_codes (
  email TEXT PRIMARY KEY, codeHash TEXT NOT NULL,
  expiresAt TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
  createdAt TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS records (
  userId TEXT NOT NULL, tableName TEXT NOT NULL, recordId TEXT NOT NULL,
  payloadJson TEXT NOT NULL DEFAULT '{}', updatedAt TEXT NOT NULL,
  deletedAt TEXT, version INTEGER NOT NULL DEFAULT 1,
  serverSeq INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (userId, tableName, recordId)
);
CREATE INDEX IF NOT EXISTS idx_records_pull ON records(userId, serverSeq);
CREATE TABLE IF NOT EXISTS record_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL, tableName TEXT NOT NULL, recordId TEXT NOT NULL,
  payloadJson TEXT NOT NULL DEFAULT '{}', updatedAt TEXT NOT NULL,
  deletedAt TEXT, version INTEGER NOT NULL DEFAULT 1,
  reason TEXT NOT NULL DEFAULT 'overwritten', archivedAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_record_history_user
  ON record_history(userId, tableName, recordId);
CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY, account_id TEXT, platform TEXT, appVersion TEXT,
  createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL,
  lastSeenAt TEXT, revokedAt TEXT
);
CREATE INDEX IF NOT EXISTS idx_devices_account ON devices(account_id);
CREATE TABLE IF NOT EXISTS cloud_meta (
  key TEXT PRIMARY KEY, value INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS announcements (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, message TEXT NOT NULL,
  target TEXT NOT NULL DEFAULT 'all', startsAt TEXT, endsAt TEXT,
  frequencyCap INTEGER NOT NULL DEFAULT 1,
  active INTEGER NOT NULL DEFAULT 1,
  createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS app_update_config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  latestVersion TEXT, minSupportedVersion TEXT, message TEXT,
  urgency TEXT NOT NULL DEFAULT 'optional', storeUrl TEXT, updatedAt TEXT
);
CREATE TABLE IF NOT EXISTS usage_counters (
  subjectType TEXT NOT NULL, subjectId TEXT NOT NULL, day TEXT NOT NULL,
  kind TEXT NOT NULL, count INTEGER NOT NULL DEFAULT 0,
  updatedAt TEXT NOT NULL,
  PRIMARY KEY (subjectType, subjectId, day, kind)
);
CREATE TABLE IF NOT EXISTS feature_flags (
  key TEXT PRIMARY KEY, enabled INTEGER NOT NULL DEFAULT 1,
  description TEXT NOT NULL DEFAULT '', updatedAt TEXT, updatedBy TEXT
);
INSERT OR IGNORE INTO feature_flags (key, enabled, description) VALUES
  ('cloud_accounts', 1, 'Email/Google account creation and sign-in'),
  ('cloud_sync', 1, 'Record sync push/pull for signed-in tailors'),
  ('announcements', 1, 'In-app announcements feed'),
  ('app_update_prompt', 1, 'App-update prompt config served to the app'),
  ('studio_gallery', 1, 'Reference gallery matching in AI Studio'),
  ('premium_billing', 0, 'Premium billing (not built yet; plan is owner-toggled)');
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actorType TEXT NOT NULL, actorId TEXT, action TEXT NOT NULL,
  targetType TEXT, targetId TEXT, detailJson TEXT NOT NULL DEFAULT '{}',
  ip TEXT, createdAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(createdAt);
CREATE INDEX IF NOT EXISTS idx_audit_action ON audit_log(action);
`;

// App tables allowed to sync (plan §3.6: notifications stay device-local).
export const SYNC_TABLES = new Set([
  'customers', 'measurements', 'jobs', 'job_reminders', 'scratch_notes',
  'job_images', 'studio_concepts', 'studio_chat_messages',
  'studio_chat_threads', 'settings',
]);

export const DEFAULT_PBKDF2_ITERATIONS = 600_000;
export const ACCESS_TOKEN_TTL_SECONDS = 60 * 60; // 1 h
export const REFRESH_TOKEN_TTL_SECONDS = 90 * 24 * 60 * 60; // 90 days
export const VERIFICATION_CODE_TTL_SECONDS = 10 * 60; // 10 min
export const VERIFICATION_MAX_ATTEMPTS = 5;
export const MAX_SYNC_ENTRIES = 500;
export const MAX_SYNC_PAYLOAD_BYTES = 64 * 1024;
export const MAX_CLOUD_BODY_BYTES = 2_000_000;
export const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
export const GOOGLE_ISSUERS = new Set([
  'https://accounts.google.com',
  'accounts.google.com',
]);

export class CloudError extends Error {
  constructor(status, error, message, extra = {}) {
    super(message);
    this.status = status;
    this.error = error;
    this.extra = extra;
  }
}

function validationError(message) {
  return new CloudError(400, 'validation', message);
}
function unauthorized(message = 'Sign in required.') {
  return new CloudError(401, 'unauthorized', message);
}
function setupRequired(what, how) {
  return new CloudError(
    503,
    'setup_required',
    `Cloud accounts are not set up yet: ${what} is missing. ${how}`,
  );
}

const SECRET_HOW =
  'In the Cloudflare dashboard: Workers & Pages → tailorbook-studio → ' +
  'Settings → Variables and Secrets → Add → type Secret (not plain text) → ' +
  'Deploy. See worker/docs/cloud-setup.md.';

// ---------------------------------------------------------------------------
// Bindings / config
// ---------------------------------------------------------------------------

/** Dedicated CLOUD_DB if bound, else the existing gallery DB. */
export function cloudDb(env) {
  const db = env?.CLOUD_DB || env?.DB;
  return db && typeof db.prepare === 'function' ? db : null;
}

export function requireDb(env) {
  const db = cloudDb(env);
  if (!db) {
    throw setupRequired(
      'the cloud database binding (CLOUD_DB or DB)',
      'Bind a D1 database as CLOUD_DB (preferred) or keep the existing DB ' +
        'binding; the cloud tables are additive. See worker/docs/cloud-setup.md.',
    );
  }
  return db;
}

function requireAuthSecret(env) {
  const secret = typeof env?.AUTH_SECRET === 'string' ? env.AUTH_SECRET : '';
  if (secret.length < 32) {
    throw setupRequired(
      'AUTH_SECRET (a Secret of at least 32 characters)',
      SECRET_HOW,
    );
  }
  return secret;
}

function requireKv(env) {
  if (!env?.STUDIO_KV || typeof env.STUDIO_KV.get !== 'function') {
    throw setupRequired(
      'the STUDIO_KV namespace (rate limits)',
      'Bind the existing STUDIO_KV namespace. See worker/docs/cloud-setup.md.',
    );
  }
  return env.STUDIO_KV;
}

const schemaReady = new WeakMap(); // db object -> Promise, per isolate

/** Idempotent schema apply (same pattern as gallery ensureSchema). */
export function ensureCloudSchema(env) {
  const db = requireDb(env);
  let pending = schemaReady.get(db);
  if (!pending) {
    pending = db
      .exec(CLOUD_SCHEMA.replace(/\n/g, ' '))
      .then(() => true)
      .catch((err) => {
        schemaReady.delete(db);
        throw err;
      });
    schemaReady.set(db, pending);
  }
  return pending;
}

function pbkdf2Iterations(env) {
  const n = Number.parseInt(env?.PBKDF2_ITERATIONS, 10);
  return Number.isInteger(n) && n >= 1_000 ? n : DEFAULT_PBKDF2_ITERATIONS;
}

function isTestMode(env) {
  return env?.AUTH_TEST_MODE === 'true';
}

// ---------------------------------------------------------------------------
// Encoding / crypto helpers (WebCrypto only)
// ---------------------------------------------------------------------------

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function bytesToBase64Url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function base64UrlToBytes(text) {
  const padded = text.replace(/-/g, '+').replace(/_/g, '/')
    .padEnd(Math.ceil(text.length / 4) * 4, '=');
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function randomBytes(length) {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytes;
}

export async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(text));
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

function timingSafeEqual(a, b) {
  const len = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < len; i += 1) {
    const ca = i < a.length ? a.charCodeAt(i) : 0;
    const cb = i < b.length ? b.charCodeAt(i) : 0;
    diff |= ca ^ cb;
  }
  return diff === 0;
}

async function hmacKey(secret) {
  return crypto.subtle.importKey(
    'raw', encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'],
  );
}

// --- Passwords --------------------------------------------------------------

export async function hashPassword(password, env) {
  const iterations = pbkdf2Iterations(env);
  const salt = randomBytes(16);
  const key = await crypto.subtle.importKey(
    'raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256,
  );
  return {
    passwordHash:
      `pbkdf2-sha256$${iterations}$${bytesToBase64Url(new Uint8Array(bits))}`,
    salt: bytesToBase64Url(salt),
  };
}

export async function verifyPassword(password, user) {
  if (!user?.passwordHash || !user?.salt) return false;
  const match = /^pbkdf2-sha256\$(\d+)\$([A-Za-z0-9_-]+)$/.exec(user.passwordHash);
  if (!match) return false;
  const iterations = Number.parseInt(match[1], 10);
  if (!Number.isInteger(iterations) || iterations < 1) return false;
  let salt;
  try {
    salt = base64UrlToBytes(user.salt);
  } catch {
    return false;
  }
  const key = await crypto.subtle.importKey(
    'raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256,
  );
  return timingSafeEqual(bytesToBase64Url(new Uint8Array(bits)), match[2]);
}

// --- Access JWT (HS256) ------------------------------------------------------

export async function signAccessToken(env, user, sessionId, now = new Date()) {
  const secret = requireAuthSecret(env);
  const iat = Math.floor(now.getTime() / 1000);
  const header = bytesToBase64Url(encoder.encode(
    JSON.stringify({ alg: 'HS256', typ: 'JWT' }),
  ));
  const payload = bytesToBase64Url(encoder.encode(JSON.stringify({
    sub: user.id,
    email: user.email,
    plan: user.plan || 'free',
    sid: sessionId,
    jti: crypto.randomUUID(),
    iat,
    exp: iat + ACCESS_TOKEN_TTL_SECONDS,
  })));
  const signingInput = `${header}.${payload}`;
  const signature = await crypto.subtle.sign(
    'HMAC', await hmacKey(secret), encoder.encode(signingInput),
  );
  return `${signingInput}.${bytesToBase64Url(new Uint8Array(signature))}`;
}

/** Verified JWT claims, or null. Algorithm is pinned to HS256. */
export async function verifyAccessToken(env, token, now = new Date()) {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  let header;
  let claims;
  let signature;
  try {
    header = JSON.parse(decoder.decode(base64UrlToBytes(parts[0])));
    claims = JSON.parse(decoder.decode(base64UrlToBytes(parts[1])));
    signature = base64UrlToBytes(parts[2]);
  } catch {
    return null;
  }
  if (header?.alg !== 'HS256') return null;
  const secret = requireAuthSecret(env);
  const valid = await crypto.subtle.verify(
    'HMAC', await hmacKey(secret), signature,
    encoder.encode(`${parts[0]}.${parts[1]}`),
  ).catch(() => false);
  if (!valid) return null;
  const nowSec = Math.floor(now.getTime() / 1000);
  if (!claims?.sub || typeof claims.exp !== 'number' || claims.exp <= nowSec) {
    return null;
  }
  return claims;
}

function bearerToken(request) {
  const header = request.headers.get('Authorization') || '';
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : null;
}

/** Authenticated user row for a request, or throws 401/503. */
export async function requireUser(request, env, now = new Date()) {
  requireAuthSecret(env);
  const db = requireDb(env);
  await ensureCloudSchema(env);
  const claims = await verifyAccessToken(env, bearerToken(request), now);
  if (!claims) throw unauthorized('Your sign-in has expired. Please sign in again.');
  const user = await db.prepare('SELECT * FROM users WHERE id = ?')
    .bind(claims.sub).first();
  if (!user || user.deletedAt) throw unauthorized('This account no longer exists.');
  if (user.suspendedAt) {
    throw new CloudError(403, 'account_suspended',
      'This account has been suspended. Please contact TailorBook support.');
  }
  return user;
}

/**
 * Optional account identity for device registration: returns the user id
 * if the Authorization header carries a valid account JWT, else null.
 * Never throws for a missing/invalid header (device register stays open);
 * a missing AUTH_SECRET simply means "no account link yet".
 */
export async function optionalAccountId(request, env, now = new Date()) {
  try {
    const claims = await verifyAccessToken(env, bearerToken(request), now);
    return claims?.sub || null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Rate limiting (KV fixed windows; guardrails, eventually consistent)
// ---------------------------------------------------------------------------

function rateLimitValue(env, name, fallback) {
  const n = Number.parseInt(env?.[name], 10);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

/**
 * Count one hit against `key` in the current window; throw 429 past the
 * limit. Key includes the window bucket so counters self-expire.
 */
export async function rateLimit(env, key, limit, windowSeconds, now = new Date()) {
  const kv = requireKv(env);
  const bucket = Math.floor(now.getTime() / 1000 / windowSeconds);
  const kvKey = `cloud-rate:${key}:${bucket}`;
  const current = Number.parseInt(await kv.get(kvKey), 10);
  const count = Number.isInteger(current) && current > 0 ? current : 0;
  if (count >= limit) {
    throw new CloudError(
      429,
      'rate_limited',
      'Too many tries. Please wait a little and try again.',
      { retryAfterSeconds: windowSeconds - (Math.floor(now.getTime() / 1000) % windowSeconds) },
    );
  }
  await kv.put(kvKey, String(count + 1), {
    expirationTtl: Math.max(60, windowSeconds),
  });
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

export function normalizeEmail(value) {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  if (email.length < 5 || email.length > 254) return null;
  // Deliberately simple: one @, a dot in the domain, no spaces/controls.
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return null;
  return email;
}

function requireEmail(value) {
  const email = normalizeEmail(value);
  if (!email) throw validationError('Enter a valid email address.');
  return email;
}

function requirePassword(value) {
  if (typeof value !== 'string' || value.length < 8) {
    throw validationError('Password must be at least 8 characters.');
  }
  if (value.length > 256) throw validationError('Password is too long.');
  return value;
}

function optionalDeviceId(value) {
  if (value === undefined || value === null || value === '') return null;
  const deviceId = validateDeviceId(value);
  if (!deviceId) throw validationError('deviceId must be a UUID.');
  return deviceId;
}

export async function readCloudJson(request) {
  const text = await request.text();
  if (encoder.encode(text).length > MAX_CLOUD_BODY_BYTES) {
    throw validationError('Request body is too large.');
  }
  if (!text.trim()) return {};
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw validationError('Request body must be valid JSON.');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw validationError('Request body must be a JSON object.');
  }
  return body;
}

// ---------------------------------------------------------------------------
// Sessions / token issuance
// ---------------------------------------------------------------------------

function publicUser(user) {
  return {
    id: user.id,
    email: user.email,
    plan: user.plan || 'free',
    emailVerified: Boolean(user.emailVerifiedAt),
    hasPassword: Boolean(user.passwordHash),
    googleLinked: Boolean(user.googleSub),
    displayName: user.displayName || null,
    cohort: user.cohort || 'pilot',
    createdAt: user.createdAt,
  };
}

async function issueSession(env, user, deviceId, now) {
  const db = requireDb(env);
  const sessionId = crypto.randomUUID();
  const refreshToken =
    `tbr1.${sessionId}.${bytesToBase64Url(randomBytes(32))}`;
  const expiresAt = new Date(
    now.getTime() + REFRESH_TOKEN_TTL_SECONDS * 1000,
  ).toISOString();
  await db.prepare(
    `INSERT INTO sessions (id, userId, refreshHash, deviceId, createdAt, expiresAt, revokedAt, lastUsedAt)
     VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`,
  ).bind(
    sessionId, user.id, await sha256Hex(refreshToken), deviceId,
    now.toISOString(), expiresAt, now.toISOString(),
  ).run();
  await db.prepare('UPDATE users SET lastActiveAt = ? WHERE id = ?')
    .bind(now.toISOString(), user.id).run().catch(() => {});
  return {
    accessToken: await signAccessToken(env, user, sessionId, now),
    refreshToken,
    tokenType: 'Bearer',
    expiresIn: ACCESS_TOKEN_TTL_SECONDS,
    refreshExpiresAt: expiresAt,
    user: publicUser(user),
  };
}

async function findUserByEmail(db, email) {
  return db.prepare('SELECT * FROM users WHERE email = ?').bind(email).first();
}

// ---------------------------------------------------------------------------
// Email verification codes + Resend delivery
// ---------------------------------------------------------------------------

function generateCode() {
  // Rejection-sample to avoid modulo bias over 000000-999999.
  const limit = Math.floor(0x100000000 / 1_000_000) * 1_000_000;
  const buf = new Uint32Array(1);
  do {
    crypto.getRandomValues(buf);
  } while (buf[0] >= limit);
  return String(buf[0] % 1_000_000).padStart(6, '0');
}

async function codeHash(env, email, code) {
  // Peppered with AUTH_SECRET: a leaked codes table alone cannot be
  // brute-forced over the 1M code space without the secret.
  return sha256Hex(`${email}:${code}:${requireAuthSecret(env)}`);
}

/**
 * Send the code via Resend. Returns 'sent' | 'not_configured' | 'failed'.
 * Never logs or returns the code. In AUTH_TEST_MODE no email is sent and
 * the caller may surface the code as devVerificationCode (local tests).
 */
async function deliverCode(env, email, code, fetchImpl) {
  if (isTestMode(env)) return 'test_mode';
  if (!env?.RESEND_API_KEY) return 'not_configured';
  const from = typeof env.EMAIL_FROM === 'string' && env.EMAIL_FROM.trim()
    ? env.EMAIL_FROM.trim()
    : 'TailorBook <onboarding@resend.dev>';
  try {
    const res = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [email],
        subject: 'Your TailorBook verification code',
        text:
          `Your TailorBook verification code is ${code}. ` +
          'It expires in 10 minutes. If you did not ask for this, ignore this email.',
      }),
    });
    return res.ok ? 'sent' : 'failed';
  } catch {
    return 'failed';
  }
}

/** Issue (or replace) the active code for an email and try to deliver it. */
async function issueVerificationCode(env, email, now, fetchImpl) {
  const db = requireDb(env);
  const code = generateCode();
  const expiresAt = new Date(
    now.getTime() + VERIFICATION_CODE_TTL_SECONDS * 1000,
  ).toISOString();
  await db.prepare(
    `INSERT INTO verification_codes (email, codeHash, expiresAt, attempts, createdAt)
     VALUES (?, ?, ?, 0, ?)
     ON CONFLICT(email) DO UPDATE SET codeHash = excluded.codeHash,
       expiresAt = excluded.expiresAt, attempts = 0,
       createdAt = excluded.createdAt`,
  ).bind(email, await codeHash(env, email, code), expiresAt, now.toISOString()).run();
  const delivery = await deliverCode(env, email, code, fetchImpl);
  const result = { emailDelivery: delivery, codeExpiresAt: expiresAt };
  if (delivery === 'test_mode') result.devVerificationCode = code;
  if (delivery === 'not_configured') {
    result.message =
      'Your account is saved, but email sending is not set up yet, so we ' +
      'could not send your verification code. The account stays pending ' +
      'until email is configured (RESEND_API_KEY — see worker/docs/cloud-setup.md).';
  } else if (delivery === 'failed') {
    result.message =
      'Your account is saved, but the verification email could not be sent ' +
      'just now. Please ask for a new code in a few minutes.';
  } else if (delivery === 'sent') {
    result.message = 'We sent a 6-digit code to your email. It expires in 10 minutes.';
  }
  return result;
}

async function checkCodeRateLimits(env, email, ip, now) {
  await rateLimit(
    env, `code-email:${email}`,
    rateLimitValue(env, 'AUTH_CODE_EMAIL_HOURLY_LIMIT', 5), 3600, now,
  );
  await rateLimit(
    env, `code-ip:${ip}`,
    rateLimitValue(env, 'AUTH_CODE_IP_HOURLY_LIMIT', 20), 3600, now,
  );
}

// ---------------------------------------------------------------------------
// Auth handlers. Each returns { status, payload }; index.js wraps JSON.
// deps.fetch is injectable for tests (Resend + Google JWKS).
// ---------------------------------------------------------------------------

export async function handleAuthRegister(request, env, now = new Date(), deps = {}) {
  const fetchImpl = deps.fetch || fetch;
  requireAuthSecret(env);
  await requireFlag(env, 'cloud_accounts',
    'Account creation is paused right now. Your records stay safe on this phone.');
  const db = requireDb(env);
  await ensureCloudSchema(env);
  const body = await readCloudJson(request);
  const email = requireEmail(body.email);
  const password = requirePassword(body.password);
  const ip = clientIpFromRequest(request);
  await rateLimit(
    env, `register-ip:${ip}`,
    rateLimitValue(env, 'AUTH_REGISTER_IP_HOURLY_LIMIT', 10), 3600, now,
  );
  await checkCodeRateLimits(env, email, ip, now);

  const existing = await findUserByEmail(db, email);
  if (existing && !existing.deletedAt && existing.emailVerifiedAt) {
    throw new CloudError(
      409, 'account_exists',
      'An account with this email already exists. Please sign in instead.',
    );
  }
  const { passwordHash, salt } = await hashPassword(password, env);
  const ts = now.toISOString();
  if (existing && !existing.deletedAt) {
    // Pending (unverified) account: re-registering resets the password and
    // issues a fresh code. It holds no records/sessions yet, so this is
    // also the "resend" recovery path if the first email never arrived.
    await db.prepare(
      'UPDATE users SET passwordHash = ?, salt = ? WHERE id = ?',
    ).bind(passwordHash, salt, existing.id).run();
  } else {
    await db.prepare(
      `INSERT INTO users (id, email, passwordHash, salt, emailVerifiedAt, googleSub, plan, createdAt, deletedAt)
       VALUES (?, ?, ?, ?, NULL, NULL, 'free', ?, NULL)`,
    ).bind(crypto.randomUUID(), email, passwordHash, salt, ts).run();
  }
  const issued = await issueVerificationCode(env, email, now, fetchImpl);
  await logAudit(env, {
    actorType: 'user', action: 'auth.register', targetType: 'user',
    detail: { email }, ip, now,
  });
  return {
    status: 201,
    payload: { status: 'pending_verification', email, ...issued },
  };
}

export async function handleAuthResendVerification(request, env, now = new Date(), deps = {}) {
  const fetchImpl = deps.fetch || fetch;
  requireAuthSecret(env);
  const db = requireDb(env);
  await ensureCloudSchema(env);
  const body = await readCloudJson(request);
  const email = requireEmail(body.email);
  const ip = clientIpFromRequest(request);
  await checkCodeRateLimits(env, email, ip, now);
  const user = await findUserByEmail(db, email);
  // Same response shape whether or not a pending account exists, so this
  // endpoint cannot be used to probe which emails are registered. A code
  // is only actually issued for a pending account.
  if (!user || user.deletedAt || user.emailVerifiedAt) {
    return {
      status: 200,
      payload: {
        status: 'pending_verification', email,
        message: 'If that email has a pending TailorBook account, a new code is on its way.',
      },
    };
  }
  const issued = await issueVerificationCode(env, email, now, fetchImpl);
  return {
    status: 200,
    payload: { status: 'pending_verification', email, ...issued },
  };
}

export async function handleAuthVerify(request, env, now = new Date()) {
  requireAuthSecret(env);
  const db = requireDb(env);
  await ensureCloudSchema(env);
  const body = await readCloudJson(request);
  const email = requireEmail(body.email);
  const code = typeof body.code === 'string' ? body.code.trim() : '';
  if (!/^\d{6}$/.test(code)) {
    throw validationError('Enter the 6-digit code from your email.');
  }
  const deviceId = optionalDeviceId(body.deviceId);
  const ip = clientIpFromRequest(request);
  await rateLimit(
    env, `verify-ip:${ip}`,
    rateLimitValue(env, 'AUTH_VERIFY_IP_HOURLY_LIMIT', 30), 3600, now,
  );

  const row = await db.prepare(
    'SELECT * FROM verification_codes WHERE email = ?',
  ).bind(email).first();
  const user = await findUserByEmail(db, email);
  if (!row || !user || user.deletedAt) {
    throw new CloudError(400, 'invalid_code', 'That code is not valid. Ask for a new code.');
  }
  if (new Date(row.expiresAt).getTime() <= now.getTime()) {
    await db.prepare('DELETE FROM verification_codes WHERE email = ?')
      .bind(email).run();
    throw new CloudError(400, 'code_expired', 'That code has expired. Ask for a new code.');
  }
  if (row.attempts >= VERIFICATION_MAX_ATTEMPTS) {
    await db.prepare('DELETE FROM verification_codes WHERE email = ?')
      .bind(email).run();
    throw new CloudError(
      429, 'too_many_attempts',
      'Too many wrong tries. Ask for a new code.',
    );
  }
  const presented = await codeHash(env, email, code);
  if (!timingSafeEqual(presented, row.codeHash)) {
    const attempts = row.attempts + 1;
    if (attempts >= VERIFICATION_MAX_ATTEMPTS) {
      await db.prepare('DELETE FROM verification_codes WHERE email = ?')
        .bind(email).run();
    } else {
      await db.prepare(
        'UPDATE verification_codes SET attempts = ? WHERE email = ?',
      ).bind(attempts, email).run();
    }
    throw new CloudError(
      400, 'invalid_code',
      `That code is not correct. ${VERIFICATION_MAX_ATTEMPTS - attempts} tries left.`,
    );
  }
  await db.prepare('DELETE FROM verification_codes WHERE email = ?')
    .bind(email).run();
  if (!user.emailVerifiedAt) {
    await db.prepare('UPDATE users SET emailVerifiedAt = ? WHERE id = ?')
      .bind(now.toISOString(), user.id).run();
    user.emailVerifiedAt = now.toISOString();
  }
  await logAudit(env, {
    actorType: 'user', actorId: user.id, action: 'auth.verify',
    targetType: 'user', targetId: user.id, ip, now,
  });
  return { status: 200, payload: await issueSession(env, user, deviceId, now) };
}

export async function handleAuthLogin(request, env, now = new Date()) {
  requireAuthSecret(env);
  const db = requireDb(env);
  await ensureCloudSchema(env);
  const body = await readCloudJson(request);
  const email = requireEmail(body.email);
  const password = typeof body.password === 'string' ? body.password : '';
  if (!password) throw validationError('Enter your password.');
  const deviceId = optionalDeviceId(body.deviceId);
  const ip = clientIpFromRequest(request);
  await rateLimit(
    env, `login-email:${email}`,
    rateLimitValue(env, 'AUTH_LOGIN_EMAIL_LIMIT', 10), 900, now,
  );
  await rateLimit(
    env, `login-ip:${ip}`,
    rateLimitValue(env, 'AUTH_LOGIN_IP_LIMIT', 30), 900, now,
  );

  const user = await findUserByEmail(db, email);
  // Run a dummy verification for unknown/Google-only accounts so response
  // timing does not reveal whether the email is registered.
  const passwordOk = user && !user.deletedAt && user.passwordHash
    ? await verifyPassword(password, user)
    : await verifyPassword(password, {
        passwordHash: `pbkdf2-sha256$${pbkdf2Iterations(env)}$${'A'.repeat(43)}`,
        salt: bytesToBase64Url(new Uint8Array(16)),
      }).then(() => false);
  if (!user || user.deletedAt || !passwordOk) {
    throw unauthorized('Email or password is not correct.');
  }
  if (user.suspendedAt) {
    throw new CloudError(403, 'account_suspended',
      'This account has been suspended. Please contact TailorBook support.');
  }
  if (!user.emailVerifiedAt) {
    throw new CloudError(
      403, 'email_not_verified',
      'Please verify your email first. Ask for a new code if the first one expired.',
    );
  }
  await logAudit(env, {
    actorType: 'user', actorId: user.id, action: 'auth.login',
    targetType: 'user', targetId: user.id, ip, now,
  });
  return { status: 200, payload: await issueSession(env, user, deviceId, now) };
}

// --- Google sign-in ----------------------------------------------------------

let jwksCache = { url: null, keys: null, fetchedAt: 0 };

export async function fetchGoogleJwks(env, fetchImpl, now = new Date()) {
  const url = typeof env?.GOOGLE_JWKS_URL === 'string' && env.GOOGLE_JWKS_URL
    ? env.GOOGLE_JWKS_URL
    : GOOGLE_JWKS_URL;
  const fresh = jwksCache.url === url && jwksCache.keys
    && now.getTime() - jwksCache.fetchedAt < 60 * 60 * 1000;
  if (fresh) return jwksCache.keys;
  const res = await fetchImpl(url);
  if (!res.ok) throw new Error(`JWKS fetch failed: ${res.status}`);
  const body = await res.json();
  const keys = Array.isArray(body?.keys) ? body.keys : [];
  jwksCache = { url, keys, fetchedAt: now.getTime() };
  return keys;
}

/** Test hook: forget cached JWKS keys. */
export function resetJwksCache() {
  jwksCache = { url: null, keys: null, fetchedAt: 0 };
}

export function googleAudiences(env) {
  return String(env?.GOOGLE_CLIENT_ID || '')
    .split(',').map((s) => s.trim()).filter(Boolean);
}

/**
 * Verify a Google ID token: RS256 signature against Google's JWKS,
 * issuer, audience (our client id), expiry. Returns claims or throws
 * CloudError 401. Algorithm is pinned; the token header cannot choose it.
 */
export async function verifyGoogleIdToken(env, idToken, fetchImpl, now = new Date()) {
  const audiences = googleAudiences(env);
  if (audiences.length === 0) {
    throw setupRequired('GOOGLE_CLIENT_ID (Google sign-in)', SECRET_HOW);
  }
  if (typeof idToken !== 'string' || idToken.length > 8192) {
    throw unauthorized('Google sign-in failed. Please try again.');
  }
  const parts = idToken.split('.');
  if (parts.length !== 3) throw unauthorized('Google sign-in failed. Please try again.');
  let header;
  let claims;
  let signature;
  try {
    header = JSON.parse(decoder.decode(base64UrlToBytes(parts[0])));
    claims = JSON.parse(decoder.decode(base64UrlToBytes(parts[1])));
    signature = base64UrlToBytes(parts[2]);
  } catch {
    throw unauthorized('Google sign-in failed. Please try again.');
  }
  if (header?.alg !== 'RS256' || typeof header.kid !== 'string') {
    throw unauthorized('Google sign-in failed. Please try again.');
  }
  // Cheap claim checks before the network fetch.
  const nowSec = Math.floor(now.getTime() / 1000);
  if (!GOOGLE_ISSUERS.has(claims?.iss)) {
    throw unauthorized('Google sign-in failed. Please try again.');
  }
  if (!audiences.includes(claims?.aud)) {
    throw unauthorized('Google sign-in failed. Please try again.');
  }
  if (typeof claims.exp !== 'number' || claims.exp <= nowSec) {
    throw unauthorized('Google sign-in has expired. Please try again.');
  }
  if (!claims.sub || !normalizeEmail(claims.email || '')) {
    throw unauthorized('Google sign-in failed. Please try again.');
  }

  let keys;
  try {
    keys = await fetchGoogleJwks(env, fetchImpl, now);
  } catch {
    throw new CloudError(
      502, 'provider_failure',
      'Could not reach Google to check your sign-in. Please try again.',
    );
  }
  let jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    // Key rotation: refetch once, bypassing the cache.
    resetJwksCache();
    try {
      keys = await fetchGoogleJwks(env, fetchImpl, now);
    } catch {
      throw new CloudError(
        502, 'provider_failure',
        'Could not reach Google to check your sign-in. Please try again.',
      );
    }
    jwk = keys.find((k) => k.kid === header.kid);
  }
  if (!jwk) throw unauthorized('Google sign-in failed. Please try again.');
  let valid = false;
  try {
    const key = await crypto.subtle.importKey(
      'jwk', jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify'],
    );
    valid = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5', key, signature,
      encoder.encode(`${parts[0]}.${parts[1]}`),
    );
  } catch {
    valid = false;
  }
  if (!valid) throw unauthorized('Google sign-in failed. Please try again.');
  return claims;
}

export async function handleAuthGoogle(request, env, now = new Date(), deps = {}) {
  const fetchImpl = deps.fetch || fetch;
  requireAuthSecret(env);
  await requireFlag(env, 'cloud_accounts',
    'Account creation is paused right now. Your records stay safe on this phone.');
  if (googleAudiences(env).length === 0) {
    throw setupRequired('GOOGLE_CLIENT_ID (Google sign-in)', SECRET_HOW);
  }
  const db = requireDb(env);
  await ensureCloudSchema(env);
  const body = await readCloudJson(request);
  const deviceId = optionalDeviceId(body.deviceId);
  const ip = clientIpFromRequest(request);
  await rateLimit(
    env, `google-ip:${ip}`,
    rateLimitValue(env, 'AUTH_GOOGLE_IP_HOURLY_LIMIT', 30), 3600, now,
  );
  const claims = await verifyGoogleIdToken(env, body.idToken, fetchImpl, now);
  const email = normalizeEmail(claims.email);
  if (claims.email_verified !== true && claims.email_verified !== 'true') {
    throw unauthorized('Your Google email is not verified, so we cannot use it to sign in.');
  }

  let user = await db.prepare('SELECT * FROM users WHERE googleSub = ?')
    .bind(claims.sub).first();
  const ts = now.toISOString();
  if (user?.deletedAt) throw unauthorized('This account no longer exists.');
  if (!user) {
    user = await findUserByEmail(db, email);
    if (user?.deletedAt) throw unauthorized('This account no longer exists.');
    if (user) {
      // Link Google to the existing (password) account with the same
      // verified email; Google's verification satisfies email proof.
      await db.prepare(
        'UPDATE users SET googleSub = ?, emailVerifiedAt = COALESCE(emailVerifiedAt, ?) WHERE id = ?',
      ).bind(claims.sub, ts, user.id).run();
      user.googleSub = claims.sub;
      user.emailVerifiedAt = user.emailVerifiedAt || ts;
    } else {
      user = {
        id: crypto.randomUUID(), email, passwordHash: null, salt: null,
        emailVerifiedAt: ts, googleSub: claims.sub, plan: 'free',
        createdAt: ts, deletedAt: null,
      };
      await db.prepare(
        `INSERT INTO users (id, email, passwordHash, salt, emailVerifiedAt, googleSub, plan, createdAt, deletedAt)
         VALUES (?, ?, NULL, NULL, ?, ?, 'free', ?, NULL)`,
      ).bind(user.id, email, ts, claims.sub, ts).run();
    }
  }
  return { status: 200, payload: await issueSession(env, user, deviceId, now) };
}

// --- Refresh / logout --------------------------------------------------------

const REFRESH_RE = /^tbr1\.([0-9a-f-]{36})\.([A-Za-z0-9_-]{43})$/i;

export async function handleAuthRefresh(request, env, now = new Date()) {
  requireAuthSecret(env);
  const db = requireDb(env);
  await ensureCloudSchema(env);
  const body = await readCloudJson(request);
  const presented = typeof body.refreshToken === 'string'
    ? body.refreshToken.trim() : '';
  const match = REFRESH_RE.exec(presented);
  if (!match) throw unauthorized('Your sign-in has expired. Please sign in again.');
  const ip = clientIpFromRequest(request);
  await rateLimit(
    env, `refresh-ip:${ip}`,
    rateLimitValue(env, 'AUTH_REFRESH_IP_HOURLY_LIMIT', 120), 3600, now,
  );
  const session = await db.prepare('SELECT * FROM sessions WHERE id = ?')
    .bind(match[1].toLowerCase()).first();
  if (!session) throw unauthorized('Your sign-in has expired. Please sign in again.');
  const presentedHash = await sha256Hex(presented);
  if (!timingSafeEqual(presentedHash, session.refreshHash)) {
    throw unauthorized('Your sign-in has expired. Please sign in again.');
  }
  if (session.revokedAt) {
    // A rotated/revoked token was presented again: treat as theft and
    // revoke every session for the account.
    await db.prepare(
      'UPDATE sessions SET revokedAt = ? WHERE userId = ? AND revokedAt IS NULL',
    ).bind(now.toISOString(), session.userId).run();
    throw unauthorized('For your safety, please sign in again.');
  }
  if (new Date(session.expiresAt).getTime() <= now.getTime()) {
    throw unauthorized('Your sign-in has expired. Please sign in again.');
  }
  const user = await db.prepare('SELECT * FROM users WHERE id = ?')
    .bind(session.userId).first();
  if (!user || user.deletedAt) throw unauthorized('This account no longer exists.');
  if (user.suspendedAt) {
    throw new CloudError(403, 'account_suspended',
      'This account has been suspended. Please contact TailorBook support.');
  }
  // Rotate: old session dies, a fresh one (same device) replaces it.
  await db.prepare(
    'UPDATE sessions SET revokedAt = ?, lastUsedAt = ? WHERE id = ?',
  ).bind(now.toISOString(), now.toISOString(), session.id).run();
  return {
    status: 200,
    payload: await issueSession(env, user, session.deviceId, now),
  };
}

export async function handleAuthLogout(request, env, now = new Date()) {
  requireAuthSecret(env);
  const db = requireDb(env);
  await ensureCloudSchema(env);
  const body = await readCloudJson(request).catch(() => ({}));
  const presented = typeof body.refreshToken === 'string'
    ? body.refreshToken.trim() : '';
  const match = REFRESH_RE.exec(presented);
  if (match) {
    const session = await db.prepare('SELECT * FROM sessions WHERE id = ?')
      .bind(match[1].toLowerCase()).first();
    if (session && timingSafeEqual(await sha256Hex(presented), session.refreshHash)
        && !session.revokedAt) {
      await db.prepare('UPDATE sessions SET revokedAt = ? WHERE id = ?')
        .bind(now.toISOString(), session.id).run();
    }
  } else {
    // Fall back to the access token's session id.
    const claims = await verifyAccessToken(env, bearerToken(request), now)
      .catch(() => null);
    if (claims?.sid) {
      await db.prepare(
        'UPDATE sessions SET revokedAt = ? WHERE id = ? AND revokedAt IS NULL',
      ).bind(now.toISOString(), claims.sid).run();
    }
  }
  // Always ok: logout must not reveal whether a token was valid.
  return { status: 200, payload: { ok: true } };
}

// ---------------------------------------------------------------------------
// Account handlers
// ---------------------------------------------------------------------------

export async function handleAccountGet(request, env, now = new Date()) {
  const user = await requireUser(request, env, now);
  const db = requireDb(env);
  const devices = await db.prepare(
    'SELECT id, platform, appVersion, lastSeenAt, createdAt FROM devices WHERE account_id = ?',
  ).bind(user.id).all();
  return {
    status: 200,
    payload: {
      account: publicUser(user),
      devices: (devices.results || []).map((d) => ({
        deviceId: d.id, platform: d.platform, appVersion: d.appVersion,
        lastSeenAt: d.lastSeenAt, linkedAt: d.createdAt,
      })),
    },
  };
}

export async function handleAccountExport(request, env, now = new Date()) {
  const user = await requireUser(request, env, now);
  const db = requireDb(env);
  const LIMIT = 50_000;
  const rows = await db.prepare(
    `SELECT tableName, recordId, payloadJson, updatedAt, deletedAt, version, serverSeq
     FROM records WHERE userId = ? ORDER BY serverSeq ASC LIMIT ?`,
  ).bind(user.id, LIMIT + 1).all();
  const results = rows.results || [];
  const truncated = results.length > LIMIT;
  return {
    status: 200,
    payload: {
      exportedAt: now.toISOString(),
      account: publicUser(user),
      truncated,
      records: results.slice(0, LIMIT).map((r) => ({
        tableName: r.tableName,
        recordId: r.recordId,
        payload: safeParseJson(r.payloadJson),
        updatedAt: r.updatedAt,
        deletedAt: r.deletedAt,
        version: r.version,
        serverSeq: r.serverSeq,
      })),
    },
  };
}

function safeParseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}

/**
 * Hard delete: records, history, sessions, codes, device links and the
 * user row. Nothing is kept (no billing records exist yet; if Play
 * Billing lands, anonymised billing retention must be added here and in
 * the privacy policy). Optional { password } confirmation: if supplied
 * it must match; Google-only accounts delete with the access token.
 */
export async function handleAccountDelete(request, env, now = new Date()) {
  const user = await requireUser(request, env, now);
  const db = requireDb(env);
  const body = await readCloudJson(request).catch(() => ({}));
  if (body.password !== undefined) {
    if (!user.passwordHash || !(await verifyPassword(String(body.password), user))) {
      throw unauthorized('Password is not correct, so the account was not deleted.');
    }
  }
  await logAudit(env, {
    actorType: 'user', actorId: user.id, action: 'account.delete',
    targetType: 'user', targetId: user.id, detail: { email: user.email }, now,
  });
  const linkedDevices = await db.prepare(
    'SELECT id FROM devices WHERE account_id = ?',
  ).bind(user.id).all();
  await db.prepare('DELETE FROM records WHERE userId = ?').bind(user.id).run();
  await db.prepare('DELETE FROM record_history WHERE userId = ?').bind(user.id).run();
  await db.prepare('DELETE FROM sessions WHERE userId = ?').bind(user.id).run();
  await db.prepare('DELETE FROM verification_codes WHERE email = ?')
    .bind(user.email).run();
  await db.prepare('DELETE FROM devices WHERE account_id = ?').bind(user.id).run();
  await db.prepare('DELETE FROM users WHERE id = ?').bind(user.id).run();
  // Best effort: clear the account link on Studio device passes in KV so
  // metering no longer attributes them to the deleted account. The pass
  // itself keeps working as an anonymous device pass.
  const kv = env?.STUDIO_KV;
  if (kv && typeof kv.get === 'function') {
    for (const row of linkedDevices.results || []) {
      try {
        const raw = await kv.get(`device:${row.id}`);
        if (!raw) continue;
        const record = JSON.parse(raw);
        if (record && record.accountId === user.id) {
          delete record.accountId;
          await kv.put(`device:${row.id}`, JSON.stringify(record));
        }
      } catch { /* best effort only */ }
    }
  }
  return { status: 200, payload: { ok: true, deleted: true } };
}

/**
 * Link a Studio device pass to the signed-in account. The caller proves
 * possession of the device pass (body.devicePass) and of the account
 * (Bearer access token). Sets devices.account_id and mirrors accountId
 * onto the KV device record so Studio metering can follow the account.
 */
export async function handleLinkDevice(request, env, now = new Date()) {
  const user = await requireUser(request, env, now);
  const db = requireDb(env);
  const body = await readCloudJson(request);
  const device = await verifyDevicePass(env, body.devicePass);
  if (!device) {
    throw unauthorized('That device pass is not valid, so it was not linked.');
  }
  const platform = typeof body.platform === 'string'
    ? body.platform.slice(0, 32) : null;
  const appVersion = typeof body.appVersion === 'string'
    ? body.appVersion.slice(0, 32) : null;
  await linkDeviceToAccount(env, {
    deviceId: device.deviceId, accountId: user.id, platform, appVersion, now,
  });
  return {
    status: 200,
    payload: { ok: true, deviceId: device.deviceId, accountId: user.id },
  };
}

/** Upsert the devices row + KV mirror. Exported for device registration. */
export async function linkDeviceToAccount(env, {
  deviceId, accountId, platform = null, appVersion = null, now = new Date(),
}) {
  const db = cloudDb(env);
  if (!db) return false;
  await ensureCloudSchema(env);
  const ts = now.toISOString();
  await db.prepare(
    `INSERT INTO devices (id, account_id, platform, appVersion, createdAt, updatedAt, lastSeenAt, revokedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, NULL)
     ON CONFLICT(id) DO UPDATE SET account_id = excluded.account_id,
       platform = COALESCE(excluded.platform, devices.platform),
       appVersion = COALESCE(excluded.appVersion, devices.appVersion),
       updatedAt = excluded.updatedAt, lastSeenAt = excluded.lastSeenAt`,
  ).bind(deviceId, accountId, platform, appVersion, ts, ts, ts).run();
  const kv = env?.STUDIO_KV;
  if (kv && typeof kv.get === 'function') {
    try {
      const raw = await kv.get(`device:${deviceId}`);
      if (raw) {
        const record = JSON.parse(raw);
        if (record && typeof record === 'object') {
          record.accountId = accountId;
          await kv.put(`device:${deviceId}`, JSON.stringify(record));
        }
      }
    } catch { /* KV mirror is best effort; D1 row is the record */ }
  }
  return true;
}

// ---------------------------------------------------------------------------
// Sync push / pull
// ---------------------------------------------------------------------------

async function allocateSeqBlock(db, count) {
  // Atomic counter bump; returns the first seq of the reserved block.
  const row = await db.prepare(
    `INSERT INTO cloud_meta (key, value) VALUES ('record_seq', ?)
     ON CONFLICT(key) DO UPDATE SET value = value + excluded.value
     RETURNING value`,
  ).bind(count).first();
  const end = Number(row?.value);
  if (!Number.isInteger(end) || end < count) {
    throw new Error('record_seq allocation failed');
  }
  return end - count + 1;
}

function validateSyncEntry(entry, index, now) {
  const label = `entries[${index}]`;
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
    return { error: `${label} must be an object.` };
  }
  if (!SYNC_TABLES.has(entry.tableName)) {
    return { error: `${label}.tableName is not a syncable table.` };
  }
  if (typeof entry.recordId !== 'string'
      || entry.recordId.length < 1 || entry.recordId.length > 128) {
    return { error: `${label}.recordId must be a string of 1-128 characters.` };
  }
  const updatedAtMs = typeof entry.updatedAt === 'string'
    ? Date.parse(entry.updatedAt) : NaN;
  if (!Number.isFinite(updatedAtMs)) {
    return { error: `${label}.updatedAt must be an ISO-8601 timestamp.` };
  }
  // Clock-skew guard: a phone clock far in the future would win every
  // future conflict. Allow 24 h of skew, reject beyond that.
  if (updatedAtMs > now.getTime() + 24 * 60 * 60 * 1000) {
    return { error: `${label}.updatedAt is too far in the future; check the phone clock.` };
  }
  let deletedAt = null;
  if (entry.deletedAt !== undefined && entry.deletedAt !== null) {
    if (typeof entry.deletedAt !== 'string'
        || !Number.isFinite(Date.parse(entry.deletedAt))) {
      return { error: `${label}.deletedAt must be an ISO-8601 timestamp or null.` };
    }
    deletedAt = new Date(entry.deletedAt).toISOString();
  }
  let payloadJson = '{}';
  if (entry.payload !== undefined && entry.payload !== null) {
    if (typeof entry.payload !== 'object' || Array.isArray(entry.payload)) {
      return { error: `${label}.payload must be an object.` };
    }
    payloadJson = JSON.stringify(entry.payload);
    if (encoder.encode(payloadJson).length > MAX_SYNC_PAYLOAD_BYTES) {
      return { error: `${label}.payload is larger than 64 KB; photos sync separately, not inside records.` };
    }
  } else if (!deletedAt) {
    return { error: `${label}.payload is required unless the record is deleted.` };
  }
  return {
    entry: {
      tableName: entry.tableName,
      recordId: entry.recordId,
      payloadJson,
      updatedAt: new Date(updatedAtMs).toISOString(),
      updatedAtMs,
      deletedAt,
    },
  };
}

async function archiveHistory(db, userId, row, reason, now) {
  await db.prepare(
    `INSERT INTO record_history (userId, tableName, recordId, payloadJson, updatedAt, deletedAt, version, reason, archivedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(
    userId, row.tableName, row.recordId, row.payloadJson, row.updatedAt,
    row.deletedAt ?? null, row.version ?? 1, reason, now.toISOString(),
  ).run();
}

/**
 * POST /v1/sync/push { entries: [{tableName, recordId, payload,
 * updatedAt, deletedAt?}] } — batch outbox drain, last-write-wins per
 * record. Idempotent: re-pushing the same state is accepted as a no-op.
 */
export async function handleSyncPush(request, env, now = new Date()) {
  const user = await requireUser(request, env, now);
  await requireFlag(env, 'cloud_sync',
    'Saving records online is paused right now. They stay safe on this phone and will sync when it resumes.');
  const db = requireDb(env);
  const ip = clientIpFromRequest(request);
  await rateLimit(
    env, `sync-push:${user.id}`,
    rateLimitValue(env, 'SYNC_PUSH_HOURLY_LIMIT', 600), 3600, now,
  );
  await rateLimit(
    env, `sync-push-ip:${ip}`,
    rateLimitValue(env, 'SYNC_PUSH_IP_HOURLY_LIMIT', 1200), 3600, now,
  );
  const body = await readCloudJson(request);
  const rawEntries = body.entries ?? body.records;
  if (!Array.isArray(rawEntries)) {
    throw validationError('Send { entries: [...] } with the records to save online.');
  }
  if (rawEntries.length > MAX_SYNC_ENTRIES) {
    throw validationError(
      `At most ${MAX_SYNC_ENTRIES} records per push; send the rest in the next batch.`,
    );
  }

  const accepted = [];
  const rejected = [];
  const valid = [];
  rawEntries.forEach((raw, i) => {
    const { entry, error } = validateSyncEntry(raw, i, now);
    if (error) {
      rejected.push({
        tableName: raw?.tableName ?? null,
        recordId: raw?.recordId ?? null,
        reason: 'invalid',
        message: error,
      });
    } else {
      valid.push(entry);
    }
  });

  // Reserve sequence numbers for the writes we are about to make. Stale
  // entries waste a seq; gaps are harmless for a > cursor pull.
  let nextSeq = valid.length ? await allocateSeqBlock(db, valid.length) : 0;

  for (const entry of valid) {
    const existing = await db.prepare(
      'SELECT * FROM records WHERE userId = ? AND tableName = ? AND recordId = ?',
    ).bind(user.id, entry.tableName, entry.recordId).first();

    if (!existing) {
      const seq = nextSeq; nextSeq += 1;
      await db.prepare(
        `INSERT INTO records (userId, tableName, recordId, payloadJson, updatedAt, deletedAt, version, serverSeq)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?)`,
      ).bind(
        user.id, entry.tableName, entry.recordId, entry.payloadJson,
        entry.updatedAt, entry.deletedAt, seq,
      ).run();
      accepted.push({
        tableName: entry.tableName, recordId: entry.recordId,
        version: 1, serverSeq: seq,
      });
      continue;
    }

    const existingMs = Date.parse(existing.updatedAt);
    const sameState = existing.payloadJson === entry.payloadJson
      && (existing.deletedAt ?? null) === entry.deletedAt;
    if (entry.updatedAtMs < existingMs
        || (entry.updatedAtMs === existingMs && !sameState)) {
      // Stale (or same-timestamp conflicting) write loses; keep the
      // losing version in history for support recovery.
      if (!sameState) {
        await archiveHistory(db, user.id, {
          tableName: entry.tableName, recordId: entry.recordId,
          payloadJson: entry.payloadJson, updatedAt: entry.updatedAt,
          deletedAt: entry.deletedAt, version: existing.version,
        }, 'stale_push', now);
      }
      rejected.push({
        tableName: entry.tableName, recordId: entry.recordId,
        reason: 'stale',
        serverUpdatedAt: existing.updatedAt,
        serverVersion: existing.version,
        serverSeq: existing.serverSeq,
      });
      continue;
    }
    if (sameState) {
      // Idempotent re-push of the current state.
      accepted.push({
        tableName: entry.tableName, recordId: entry.recordId,
        version: existing.version, serverSeq: existing.serverSeq,
      });
      continue;
    }
    // Incoming wins: archive the overwritten server version first.
    await archiveHistory(db, user.id, existing, 'overwritten', now);
    const seq = nextSeq; nextSeq += 1;
    const version = existing.version + 1;
    await db.prepare(
      `UPDATE records SET payloadJson = ?, updatedAt = ?, deletedAt = ?,
         version = ?, serverSeq = ?
       WHERE userId = ? AND tableName = ? AND recordId = ?`,
    ).bind(
      entry.payloadJson, entry.updatedAt, entry.deletedAt, version, seq,
      user.id, entry.tableName, entry.recordId,
    ).run();
    accepted.push({
      tableName: entry.tableName, recordId: entry.recordId, version, serverSeq: seq,
    });
  }

  const cursorRow = await db.prepare(
    "SELECT value FROM cloud_meta WHERE key = 'record_seq'",
  ).first();
  return {
    status: 200,
    payload: {
      accepted,
      rejected,
      cursor: Number(cursorRow?.value) || 0,
      serverTime: now.toISOString(),
    },
  };
}

/** GET /v1/sync/pull?since=<serverSeq>&limit=<n> — delta pull. */
export async function handleSyncPull(request, env, now = new Date()) {
  const user = await requireUser(request, env, now);
  await requireFlag(env, 'cloud_sync',
    'Saving records online is paused right now. They stay safe on this phone and will sync when it resumes.');
  const db = requireDb(env);
  const url = new URL(request.url);
  const sinceRaw = Number.parseInt(url.searchParams.get('since') || '0', 10);
  const since = Number.isInteger(sinceRaw) && sinceRaw >= 0 ? sinceRaw : 0;
  const limitRaw = Number.parseInt(url.searchParams.get('limit') || '500', 10);
  const limit = Number.isInteger(limitRaw)
    ? Math.min(1000, Math.max(1, limitRaw)) : 500;
  const rows = await db.prepare(
    `SELECT tableName, recordId, payloadJson, updatedAt, deletedAt, version, serverSeq
     FROM records WHERE userId = ? AND serverSeq > ?
     ORDER BY serverSeq ASC LIMIT ?`,
  ).bind(user.id, since, limit + 1).all();
  const results = rows.results || [];
  const hasMore = results.length > limit;
  const page = results.slice(0, limit);
  return {
    status: 200,
    payload: {
      records: page.map((r) => ({
        tableName: r.tableName,
        recordId: r.recordId,
        payload: safeParseJson(r.payloadJson),
        updatedAt: r.updatedAt,
        deletedAt: r.deletedAt,
        version: r.version,
        serverSeq: r.serverSeq,
      })),
      cursor: page.length ? page[page.length - 1].serverSeq : since,
      hasMore,
      serverTime: now.toISOString(),
    },
  };
}

// ---------------------------------------------------------------------------
// Router: returns { status, payload } or null if not a cloud route.
// ---------------------------------------------------------------------------

const CLOUD_ROUTES = new Map([
  ['POST /v1/auth/register', handleAuthRegister],
  ['POST /v1/auth/verify', handleAuthVerify],
  ['POST /v1/auth/resend-verification', handleAuthResendVerification],
  ['POST /v1/auth/login', handleAuthLogin],
  ['POST /v1/auth/google', handleAuthGoogle],
  ['POST /v1/auth/refresh', handleAuthRefresh],
  ['POST /v1/auth/logout', handleAuthLogout],
  ['GET /v1/account', handleAccountGet],
  ['DELETE /v1/account', handleAccountDelete],
  ['GET /v1/account/export', handleAccountExport],
  ['POST /v1/account/link-device', handleLinkDevice],
  ['POST /v1/sync/push', handleSyncPush],
  ['GET /v1/sync/pull', handleSyncPull],
]);

const CLOUD_PATHS = new Set(
  [...CLOUD_ROUTES.keys()].map((key) => key.split(' ')[1]),
);

const EMAIL_AUTH_PATHS = new Set([
  '/v1/auth/register',
  '/v1/auth/verify',
  '/v1/auth/resend-verification',
  '/v1/auth/login',
]);

/** Zero-spend pilot: Google is the only sign-in door. */
export function googleOnlyPilot(env) {
  const v = String(env?.GOOGLE_ONLY_PILOT || '').trim().toLowerCase();
  return v === 'true' || v === '1' || v === 'yes';
}

export function isCloudPath(pathname) {
  return CLOUD_PATHS.has(pathname);
}

export async function handleCloud(request, env, now = new Date(), deps = {}) {
  const { pathname } = new URL(request.url);
  if (!CLOUD_PATHS.has(pathname)) return null;
  const handler = CLOUD_ROUTES.get(`${request.method} ${pathname}`);
  if (!handler) {
    const allowed = [...CLOUD_ROUTES.keys()]
      .filter((key) => key.endsWith(` ${pathname}`))
      .map((key) => key.split(' ')[0])
      .join(', ');
    throw new CloudError(
      405, 'method_not_allowed', `Use ${allowed} for ${pathname}.`,
    );
  }
  if (googleOnlyPilot(env) && EMAIL_AUTH_PATHS.has(pathname)) {
    throw new CloudError(
      403,
      'google_only_pilot',
      'Sign in with Google to keep a safe copy online.',
    );
  }
  return handler(request, env, now, deps);
}

// ---------------------------------------------------------------------------
// Exact D1 counters, feature flags, audit log (SaaS groundwork)
// ---------------------------------------------------------------------------

/**
 * Atomically increment an exact D1 usage counter; returns the new count
 * or null when no DB is bound. KV counters remain as the fast guardrail;
 * D1 is the counter of record (KV can undercount under rapid fire).
 */
export async function incrementCounter(env, {
  subjectType, subjectId, kind, amount = 1, now = new Date(),
}) {
  const db = cloudDb(env);
  if (!db || amount <= 0) return null;
  try {
    await ensureCloudSchema(env);
    const day = now.toISOString().slice(0, 10);
    const row = await db.prepare(
      `INSERT INTO usage_counters (subjectType, subjectId, day, kind, count, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(subjectType, subjectId, day, kind)
       DO UPDATE SET count = count + excluded.count, updatedAt = excluded.updatedAt
       RETURNING count`,
    ).bind(subjectType, subjectId, day, kind, amount, now.toISOString()).first();
    return Number(row?.count) || null;
  } catch {
    return null; // counters must never break the request they measure
  }
}

export async function readCounter(env, { subjectType, subjectId, kind, day }) {
  const db = cloudDb(env);
  if (!db) return null;
  try {
    await ensureCloudSchema(env);
    const row = await db.prepare(
      `SELECT count FROM usage_counters
       WHERE subjectType = ? AND subjectId = ? AND day = ? AND kind = ?`,
    ).bind(subjectType, subjectId, day, kind).first();
    return row ? Number(row.count) : 0;
  } catch {
    return null;
  }
}

/** Feature flag check; unknown/unbound defaults to the given fallback. */
export async function isFlagEnabled(env, key, fallback = true) {
  const db = cloudDb(env);
  if (!db) return fallback;
  try {
    await ensureCloudSchema(env);
    const row = await db.prepare(
      'SELECT enabled FROM feature_flags WHERE key = ?',
    ).bind(key).first();
    return row ? Boolean(row.enabled) : fallback;
  } catch {
    return fallback;
  }
}

export async function listFlags(env) {
  const db = cloudDb(env);
  if (!db) return null;
  await ensureCloudSchema(env);
  const rows = await db.prepare(
    'SELECT key, enabled, description, updatedAt, updatedBy FROM feature_flags ORDER BY key',
  ).all();
  return (rows.results || []).map((r) => ({
    key: r.key,
    enabled: Boolean(r.enabled),
    description: r.description,
    updatedAt: r.updatedAt,
    updatedBy: r.updatedBy,
  }));
}

async function requireFlag(env, key, message) {
  if (!(await isFlagEnabled(env, key, true))) {
    throw new CloudError(403, 'feature_disabled', message);
  }
}

/**
 * Append an audit entry. Metadata only: actor/action/target ids and a
 * small detail object — never secrets, codes, tokens or record payloads.
 * Best effort: auditing must never break the action it records.
 */
export async function logAudit(env, {
  actorType, actorId = null, action, targetType = null, targetId = null,
  detail = {}, ip = null, now = new Date(),
}) {
  const db = cloudDb(env);
  if (!db) return false;
  try {
    await ensureCloudSchema(env);
    await db.prepare(
      `INSERT INTO audit_log (actorType, actorId, action, targetType, targetId, detailJson, ip, createdAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      actorType, actorId, action, targetType, targetId,
      JSON.stringify(detail).slice(0, 1000), ip, now.toISOString(),
    ).run();
    return true;
  } catch {
    return false;
  }
}
