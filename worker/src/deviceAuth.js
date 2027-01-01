// Studio auto-connect device registration.
//
// A tailor just opens the app and uses Studio: the app generates a random
// UUID deviceId once, stores it, and calls POST /v1/register to receive a
// per-device pass. No secret is embedded in the APK and the tailor never
// sees or types a token. Existing PILOT_TOKENS installs keep working.
//
// Pass format: "tbdev1.<deviceId>.<base64url(32 random bytes)>"
// The deviceId travels inside the pass so the Worker can find the device
// record; the secret part is what proves possession. Only the SHA-256
// hash of the whole pass is stored, in KV under "device:<deviceId>":
//   { passHash, createdAt, updatedAt, appVersion, revoked }
// Re-registering the same deviceId rotates the pass (the old pass stops
// working immediately, subject to KV eventual consistency).
//
// Revocation: list deviceIds in env.REVOKED_DEVICES (comma-separated), or
// call revokeDevice() to set the stored revoked flag. A revoked device
// gets 401 from every route, including /v1/register, so it cannot rotate
// its way back in under the same deviceId.
//
// Registration is rate-limited per UTC day (KV counters, ~2-day TTL):
// per IP (default 10/day) and per deviceId (default 5/day), overridable
// via REGISTER_IP_DAILY_LIMIT / REGISTER_DEVICE_DAILY_LIMIT. KV is
// eventually consistent, so these are guardrails, not hard limits — the
// daily generation caps (per-device + global) remain the real ceiling.

export const DEVICE_PASS_PREFIX = 'tbdev1';
export const DEFAULT_REGISTER_IP_DAILY_LIMIT = 10;
export const DEFAULT_REGISTER_DEVICE_DAILY_LIMIT = 5;

const PASS_SECRET_BYTES = 32;
const RATE_TTL_SECONDS = 2 * 24 * 60 * 60; // ~2 days, like usage counters
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PASS_RE = new RegExp(
  `^${DEVICE_PASS_PREFIX}\\.([0-9a-f-]{36})\\.([A-Za-z0-9_-]{43})$`,
  'i',
);
const APP_VERSION_RE = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,31}$/;

export class DeviceAuthError extends Error {
  constructor(status, error, message, extra = {}) {
    super(message);
    this.status = status;
    this.error = error;
    this.extra = extra;
  }
}

function validationError(message) {
  return new DeviceAuthError(400, 'validation', message);
}

/** Normalized (lowercase) deviceId if it is a canonical UUID, else null. */
export function validateDeviceId(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (trimmed.length !== 36 || !UUID_RE.test(trimmed)) return null;
  return trimmed.toLowerCase();
}

/** The identity a device pass resolves to for caps/feedback. */
export function tailorIdForDevice(deviceId) {
  return `device:${deviceId}`;
}

export function deviceRecordKey(deviceId) {
  return `device:${deviceId}`;
}

function utcDateKey(now) {
  return now.toISOString().slice(0, 10); // YYYY-MM-DD (UTC)
}

function nextUtcMidnight(now) {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1),
  );
}

export function registrationRateKeys(ip, deviceId, now = new Date()) {
  const day = utcDateKey(now);
  return {
    ip: `register-rate:${day}:ip:${ip}`,
    device: `register-rate:${day}:device:${deviceId}`,
  };
}

function parseLimit(value, fallback) {
  const n = Number.parseInt(value, 10);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

export function registrationLimitsFromEnv(env) {
  return {
    ipLimit: parseLimit(
      env?.REGISTER_IP_DAILY_LIMIT,
      DEFAULT_REGISTER_IP_DAILY_LIMIT,
    ),
    deviceLimit: parseLimit(
      env?.REGISTER_DEVICE_DAILY_LIMIT,
      DEFAULT_REGISTER_DEVICE_DAILY_LIMIT,
    ),
  };
}

/** Parse env.REVOKED_DEVICES ("uuid1,uuid2") into a Set of deviceIds. */
export function parseRevokedDevices(raw) {
  const revoked = new Set();
  if (typeof raw !== 'string') return revoked;
  for (const part of raw.split(',')) {
    const deviceId = validateDeviceId(part);
    if (deviceId) revoked.add(deviceId);
  }
  return revoked;
}

/** True if the device is revoked via env list or its stored record. */
export function isDeviceRevoked(env, deviceId, record = null) {
  if (record?.revoked === true) return true;
  return parseRevokedDevices(env?.REVOKED_DEVICES).has(deviceId);
}

function requireKv(env) {
  if (!env?.STUDIO_KV || typeof env.STUDIO_KV.get !== 'function') {
    throw new DeviceAuthError(
      500,
      'server_error',
      'Usage storage (STUDIO_KV) is not configured on this Worker.',
    );
  }
  return env.STUDIO_KV;
}

async function readDeviceRecord(env, deviceId) {
  const kv = requireKv(env);
  const raw = await kv.get(deviceRecordKey(deviceId));
  if (!raw) return null;
  try {
    const record = JSON.parse(raw);
    return record && typeof record === 'object' ? record : null;
  } catch {
    return null; // corrupt record: auth fails closed, register overwrites
  }
}

/**
 * Revoke a device by setting its stored revoked flag (creating a
 * tombstone if it never registered). The env REVOKED_DEVICES list is the
 * no-code route; this helper is for scripts/tests/future admin tooling.
 */
export async function revokeDevice(env, deviceIdValue, now = new Date()) {
  const deviceId = validateDeviceId(deviceIdValue);
  if (!deviceId) {
    throw validationError('deviceId must be a UUID.');
  }
  const kv = requireKv(env);
  const existing = await readDeviceRecord(env, deviceId);
  const record = {
    passHash: existing?.passHash ?? null,
    createdAt: existing?.createdAt ?? now.toISOString(),
    updatedAt: now.toISOString(),
    appVersion: existing?.appVersion ?? null,
    revoked: true,
    revokedAt: now.toISOString(),
  };
  await kv.put(deviceRecordKey(deviceId), JSON.stringify(record));
  return { deviceId, revoked: true };
}

function bytesToBase64Url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

/** A fresh pass for a device: prefix + deviceId + 32 crypto-random bytes. */
export function generateDevicePass(deviceId) {
  const secret = new Uint8Array(PASS_SECRET_BYTES);
  crypto.getRandomValues(secret);
  return `${DEVICE_PASS_PREFIX}.${deviceId}.${bytesToBase64Url(secret)}`;
}

/** { deviceId } if the string is a well-formed device pass, else null. */
export function parseDevicePass(pass) {
  if (typeof pass !== 'string') return null;
  const match = PASS_RE.exec(pass.trim());
  if (!match) return null;
  const deviceId = validateDeviceId(match[1]);
  return deviceId ? { deviceId } : null;
}

/** SHA-256 of the pass as lowercase hex. This is all that is stored. */
export async function hashPass(pass) {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(pass),
  );
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

// Timing-safe-ish comparison, same approach as index.js timingSafeEqual.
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

/**
 * Client IP for registration rate limiting. Cloudflare always sets
 * cf-connecting-ip in production; x-forwarded-for is only a local-dev /
 * test fallback and is ignored whenever cf-connecting-ip is present.
 */
export function clientIpFromRequest(request) {
  const candidates = [
    request.headers.get('cf-connecting-ip'),
    (request.headers.get('x-forwarded-for') || '').split(',')[0],
  ];
  for (const candidate of candidates) {
    const ip = (candidate || '').trim();
    if (ip && ip.length <= 64 && /^[0-9a-fA-F:.]+$/.test(ip)) return ip;
  }
  return 'unknown';
}

function validateAppVersion(value) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !APP_VERSION_RE.test(value.trim())) {
    throw validationError(
      'appVersion must be a string of at most 32 characters (letters, digits, . _ + -).',
    );
  }
  return value.trim();
}

function parseCounter(value) {
  const n = Number.parseInt(value, 10);
  return Number.isInteger(n) && n > 0 ? n : 0;
}

/**
 * Register (or re-register/rotate) a device. Returns
 * { pass, deviceId, tailorId, rotated, createdAt }; the pass is returned
 * exactly once here and never stored. Throws DeviceAuthError with
 * 400 validation / 401 unauthorized (revoked) / 429 rate_limited.
 */
export async function registerDevice({ env, body, ip, now = new Date(), accountId = null }) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw validationError('Request body must be a JSON object.');
  }
  const deviceId = validateDeviceId(body.deviceId);
  if (!deviceId) {
    throw validationError(
      'deviceId must be a client-generated random UUID (36 characters).',
    );
  }
  const appVersion = validateAppVersion(body.appVersion);
  const kv = requireKv(env);

  const existing = await readDeviceRecord(env, deviceId);
  if (isDeviceRevoked(env, deviceId, existing)) {
    throw new DeviceAuthError(
      401,
      'unauthorized',
      'This device has been revoked and cannot use Tailor Studio.',
    );
  }

  // Rate-limit registration attempts per IP and per deviceId per UTC day.
  const { ipLimit, deviceLimit } = registrationLimitsFromEnv(env);
  const keys = registrationRateKeys(ip || 'unknown', deviceId, now);
  const [ipValue, deviceValue] = await Promise.all([
    kv.get(keys.ip),
    kv.get(keys.device),
  ]);
  const ipCount = parseCounter(ipValue);
  const deviceCount = parseCounter(deviceValue);
  if (ipCount >= ipLimit || deviceCount >= deviceLimit) {
    throw new DeviceAuthError(
      429,
      'rate_limited',
      'Too many Studio registrations today. Please try again tomorrow.',
      { resetsAt: nextUtcMidnight(now).toISOString() },
    );
  }
  await Promise.all([
    kv.put(keys.ip, String(ipCount + 1), { expirationTtl: RATE_TTL_SECONDS }),
    kv.put(keys.device, String(deviceCount + 1), {
      expirationTtl: RATE_TTL_SECONDS,
    }),
  ]);

  const pass = generateDevicePass(deviceId);
  const record = {
    passHash: await hashPass(pass),
    createdAt: existing?.createdAt ?? now.toISOString(),
    updatedAt: now.toISOString(),
    appVersion,
    revoked: false,
  };
  // Cloud account link (nullable): set when registration carries a valid
  // account access token, preserved across pass rotation otherwise.
  const linkedAccountId = accountId || existing?.accountId || null;
  if (linkedAccountId) record.accountId = linkedAccountId;
  // No TTL: the device record is the pass credential, kept until revoked
  // or rotated. Writing it replaces any previous hash, so the old pass
  // stops working.
  await kv.put(deviceRecordKey(deviceId), JSON.stringify(record));

  return {
    pass,
    deviceId,
    tailorId: tailorIdForDevice(deviceId),
    rotated: Boolean(existing?.passHash),
    createdAt: record.createdAt,
    accountId: linkedAccountId,
  };
}

/**
 * Resolve a Bearer device pass to { deviceId, tailorId, authType }, or
 * null if the header is not a device pass, the device is unknown or
 * revoked, or the pass does not match the stored hash. Callers fall back
 * to pilot-token auth / a plain 401; nothing here reveals which check
 * failed.
 */
export async function authenticateDevice(request, env) {
  const header = request.headers.get('Authorization') || '';
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!match) return null;
  const presented = match[1].trim();
  const parsed = parseDevicePass(presented);
  if (!parsed) return null;

  const record = await readDeviceRecord(env, parsed.deviceId);
  if (!record?.passHash) return null;
  if (isDeviceRevoked(env, parsed.deviceId, record)) return null;
  const presentedHash = await hashPass(presented);
  if (!timingSafeEqual(presentedHash, record.passHash)) return null;
  return {
    deviceId: parsed.deviceId,
    tailorId: tailorIdForDevice(parsed.deviceId),
    authType: 'device',
    accountId: record.accountId || null,
  };
}

/**
 * Verify a device pass presented in a request body (account link flow),
 * where the Authorization header already carries the account token.
 * Returns { deviceId, tailorId, accountId } or null.
 */
export async function verifyDevicePass(env, pass) {
  if (typeof pass !== 'string') return null;
  const presented = pass.trim();
  const parsed = parseDevicePass(presented);
  if (!parsed) return null;
  const record = await readDeviceRecord(env, parsed.deviceId);
  if (!record?.passHash) return null;
  if (isDeviceRevoked(env, parsed.deviceId, record)) return null;
  const presentedHash = await hashPass(presented);
  if (!timingSafeEqual(presentedHash, record.passHash)) return null;
  return {
    deviceId: parsed.deviceId,
    tailorId: tailorIdForDevice(parsed.deviceId),
    accountId: record.accountId || null,
  };
}
