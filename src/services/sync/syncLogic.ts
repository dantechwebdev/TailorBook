// Sync-ready groundwork — pure logic, no React Native imports.
// Unit-tested in test/sync-account.test.mjs (compiled with tsconfig.test.json).
//
// Phase A (cloud groundwork): every new record gets a UUIDv7 id, deletes are
// tombstones, and every mutation appends to a transactional outbox that is
// compacted to the latest state per record. Nothing here is visible to the
// tailor; it exists so turning accounts on is a switch, not a rebuild.

// ─── UUIDv7 ───────────────────────────────────────────────────────────────────
// Time-ordered (48-bit millisecond prefix), globally unique, sortable as
// text. Existing pre-Phase-A ids are untouched — sync treats ids as opaque.

let lastMs = 0;
let sequence = 0;

function randomBytes(count: number): Uint8Array {
  const bytes = new Uint8Array(count);
  const cryptoObj = (globalThis as { crypto?: Crypto }).crypto;
  if (cryptoObj?.getRandomValues) {
    cryptoObj.getRandomValues(bytes);
  } else {
    for (let i = 0; i < count; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return bytes;
}

export interface UuidV7Options {
  /** Millisecond timestamp (defaults to Date.now()). Injectable for tests. */
  nowMs?: number;
  /** Random byte source (defaults to crypto.getRandomValues). */
  random?: (count: number) => Uint8Array;
}

export function uuidv7(options: UuidV7Options = {}): string {
  const nowMs = options.nowMs ?? Date.now();
  const rand = options.random ?? randomBytes;
  const bytes = new Uint8Array(16);

  // 48-bit big-endian millisecond timestamp.
  let ms = nowMs;
  for (let i = 5; i >= 0; i--) {
    bytes[i] = ms % 256;
    ms = Math.floor(ms / 256);
  }

  // rand_a (12 bits): monotonic sequence within the same millisecond so ids
  // minted in a burst still sort in creation order.
  if (nowMs === lastMs) {
    sequence = (sequence + 1) & 0x0fff;
  } else {
    lastMs = nowMs;
    sequence = (rand(2)[0] << 4 | rand(1)[0] >> 4) & 0x0fff;
  }
  bytes[6] = 0x70 | ((sequence >> 8) & 0x0f); // version 7
  bytes[7] = sequence & 0xff;

  // rand_b (62 bits) with variant 10xx.
  const tail = rand(8);
  bytes[8] = 0x80 | (tail[0] & 0x3f);
  for (let i = 1; i < 8; i++) bytes[8 + i] = tail[i];

  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const UUID_V7_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuidV7(value: unknown): value is string {
  return typeof value === 'string' && UUID_V7_RE.test(value);
}

/** Millisecond timestamp embedded in a UUIDv7, or null for other ids. */
export function uuidV7TimestampMs(value: string): number | null {
  if (!isUuidV7(value)) return null;
  return parseInt(value.replace(/-/g, '').slice(0, 12), 16);
}

// ─── Syncable tables + outbox ─────────────────────────────────────────────────
// notifications stay device-local. Settings sync as one 'profile' record
// (business identity); appearance/notification choices stay on the phone.

export const SYNCABLE_TABLES = [
  'customers',
  'measurements',
  'jobs',
  'job_reminders',
  'scratch_notes',
  'job_images',
  'studio_concepts',
  'studio_chat_messages',
  'studio_chat_threads',
  'settings',
] as const;

export type SyncTableName = (typeof SYNCABLE_TABLES)[number];
export type OutboxOperation = 'create' | 'update' | 'delete';

export interface OutboxEntry {
  id: string;
  tableName: SyncTableName;
  recordId: string;
  operation: OutboxOperation;
  /** Full record JSON (tombstone JSON for deletes). */
  payloadJson: string;
  createdAt: string;
  attempts: number;
}

export function makeOutboxEntry(
  tableName: SyncTableName,
  recordId: string,
  operation: OutboxOperation,
  payload: unknown,
  nowIso: string = new Date().toISOString()
): OutboxEntry {
  return {
    id: uuidv7(),
    tableName,
    recordId,
    operation,
    payloadJson: JSON.stringify(payload ?? { id: recordId }),
    createdAt: nowIso,
    attempts: 0,
  };
}

/**
 * Keep only the latest entry per record. A create followed by edits and a
 * delete collapses to the single delete tombstone, so the outbox stays
 * bounded no matter how long the tailor stays signed out. Survivors keep
 * chronological order (parents created before children push first).
 */
export function compactOutbox(entries: OutboxEntry[]): OutboxEntry[] {
  const latest = new Map<string, { entry: OutboxEntry; index: number }>();
  entries.forEach((entry, index) => {
    const key = `${entry.tableName}:${entry.recordId}`;
    const existing = latest.get(key);
    if (
      !existing ||
      entry.createdAt > existing.entry.createdAt ||
      (entry.createdAt === existing.entry.createdAt && index > existing.index)
    ) {
      latest.set(key, { entry, index });
    }
  });
  return [...latest.values()]
    .sort((a, b) =>
      a.entry.createdAt === b.entry.createdAt
        ? a.index - b.index
        : a.entry.createdAt < b.entry.createdAt
          ? -1
          : 1
    )
    .map((v) => v.entry);
}

/** Append with compaction — the web mirror's equivalent of the SQL upsert. */
export function appendToOutbox(entries: OutboxEntry[], next: OutboxEntry): OutboxEntry[] {
  return compactOutbox([...entries, next]);
}

// ─── Soft deletes ─────────────────────────────────────────────────────────────

export interface Tombstone {
  deletedAt?: string | null;
}

export function isLiveRecord<T extends Tombstone>(record: T): boolean {
  return !record.deletedAt;
}

export function liveOnly<T extends Tombstone>(records: T[]): T[] {
  return records.filter(isLiveRecord);
}

// ─── Settings split ───────────────────────────────────────────────────────────
// Profile keys describe the shop and travel with the account. Device keys
// describe this phone (theme, reminder switches, onboarding, backup stamps)
// and never leave it.

export const PROFILE_SETTING_KEYS = [
  'tailorName',
  'shopName',
  'phone',
  'location',
  'currency',
  'workDays',
  'defaultApparel',
  'profilePhotoUri',
  'profilePhotoRemoteKey',
] as const;

export const DEVICE_SETTING_KEYS = [
  'appearance',
  'notificationsEnabled',
  'onboardingComplete',
  'lastBackupAt',
  'lastSyncAt',
  'syncEnabled',
  'syncMode',
  'autoSync',
  'syncTime',
  'syncOutboxSeeded',
] as const;

export function splitSettings(settings: Record<string, string>): {
  profile: Record<string, string>;
  device: Record<string, string>;
} {
  const profile: Record<string, string> = {};
  const device: Record<string, string> = {};
  for (const [key, value] of Object.entries(settings)) {
    if ((PROFILE_SETTING_KEYS as readonly string[]).includes(key)) profile[key] = value;
    else device[key] = value;
  }
  return { profile, device };
}

export function touchesProfileSettings(patch: Record<string, unknown>): boolean {
  return Object.keys(patch).some((key) =>
    (PROFILE_SETTING_KEYS as readonly string[]).includes(key)
  );
}

// ─── SHA-256 (pure) + media content-hash keys ─────────────────────────────────
// Photos are stored under their content hash, so the same photo picked twice
// is one file, and the remote key is known before any upload happens:
//   media/<sha256-hex>.<ext>
// Pure implementation (no native crypto module) so it runs identically on
// Android, web and in tests. Verified against published test vectors.

const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

export function sha256Hex(input: Uint8Array | string): string {
  const bytes =
    typeof input === 'string' ? new TextEncoder().encode(input) : input;
  const bitLength = bytes.length * 8;
  const paddedLength = (((bytes.length + 9 + 63) >> 6) << 6);
  const padded = new Uint8Array(paddedLength);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLength - 4, bitLength >>> 0);
  view.setUint32(paddedLength - 8, Math.floor(bitLength / 0x100000000));

  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Uint32Array(64);

  for (let block = 0; block < paddedLength; block += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(block + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + ch + SHA256_K[i] + w[i]) | 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) | 0;
      h = g; g = f; f = e; e = (d + temp1) | 0;
      d = c; c = b; b = a; a = (temp1 + temp2) | 0;
    }
    h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0;
    h4 = (h4 + e) | 0; h5 = (h5 + f) | 0; h6 = (h6 + g) | 0; h7 = (h7 + h) | 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((h) => (h >>> 0).toString(16).padStart(8, '0'))
    .join('');
}

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function base64ToBytes(base64: string): Uint8Array {
  const clean = base64.replace(/^data:[^;]+;base64,/, '').replace(/\s/g, '');
  const lookup = new Map([...BASE64_CHARS].map((c, i) => [c, i]));
  const out: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const ch of clean) {
    if (ch === '=') break;
    const value = lookup.get(ch);
    if (value === undefined) continue;
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buffer >> bits) & 0xff);
    }
  }
  return new Uint8Array(out);
}

export function mediaRemoteKey(contentHash: string, extension: string): string {
  const ext = extension.replace(/^\./, '').toLowerCase() || 'jpg';
  return `media/${contentHash}.${ext}`;
}

export function contentHashFileName(contentHash: string, extension: string): string {
  const ext = extension.replace(/^\./, '').toLowerCase() || 'jpg';
  return `${contentHash}.${ext}`;
}

const HASH_FILE_RE = /([0-9a-f]{64})\.([a-z0-9]{2,5})(?:\?.*)?$/i;

/** Remote key for a photo already stored under its content-hash name. */
export function remoteKeyFromUri(uri: string | null | undefined): string | null {
  if (!uri) return null;
  const match = uri.match(HASH_FILE_RE);
  if (!match) return null;
  return mediaRemoteKey(match[1].toLowerCase(), match[2]);
}

/** Hash base64 photo contents and return its remote key. */
export function remoteKeyForBase64(base64: string, extension: string): string {
  return mediaRemoteKey(sha256Hex(base64ToBytes(base64)), extension);
}
