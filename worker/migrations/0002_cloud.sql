-- TailorBook cloud accounts + sync (Phase A backend groundwork).
--
-- Where this lives: by default the Worker uses the existing gallery D1
-- database (binding DB, tailorbook-studio-gallery) — these tables are
-- additive and do not touch designs/feedback. If a separate database is
-- provisioned later, bind it as CLOUD_DB and the Worker prefers it
-- automatically (see docs/cloud-setup.md). The Worker also runs this
-- schema idempotently on first cloud request (ensureCloudSchema), so
-- applying this file manually is belt-and-braces, not a prerequisite.
--
-- Column names are camelCase to mirror the app payloads; SQLite treats
-- identifiers case-insensitively and preserves the defined case in rows.
-- All timestamps are ISO-8601 UTC strings. Secrets are never stored raw:
-- passwordHash is PBKDF2-HMAC-SHA256 (format pbkdf2-sha256$iters$hash,
-- salt in its own column), refreshHash/codeHash are SHA-256 hex.

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  passwordHash TEXT,
  salt TEXT,
  emailVerifiedAt TEXT,
  googleSub TEXT UNIQUE,
  plan TEXT NOT NULL DEFAULT 'free',
  displayName TEXT,
  createdAt TEXT NOT NULL,
  lastActiveAt TEXT,
  suspendedAt TEXT,
  updateNudgeAt TEXT,
  cohort TEXT NOT NULL DEFAULT 'pilot',
  deletedAt TEXT
);
CREATE INDEX IF NOT EXISTS idx_users_google_sub ON users(googleSub);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  userId TEXT NOT NULL,
  refreshHash TEXT NOT NULL,
  deviceId TEXT,
  createdAt TEXT NOT NULL,
  expiresAt TEXT NOT NULL,
  revokedAt TEXT,
  lastUsedAt TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(userId);
CREATE INDEX IF NOT EXISTS idx_sessions_refresh ON sessions(refreshHash);

-- One active email verification code per email address.
CREATE TABLE IF NOT EXISTS verification_codes (
  email TEXT PRIMARY KEY,
  codeHash TEXT NOT NULL,
  expiresAt TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  createdAt TEXT NOT NULL
);

-- Synced app records, one JSON payload per (user, table, record).
-- serverSeq is a monotonic per-database sequence for delta pull cursors.
CREATE TABLE IF NOT EXISTS records (
  userId TEXT NOT NULL,
  tableName TEXT NOT NULL,
  recordId TEXT NOT NULL,
  payloadJson TEXT NOT NULL DEFAULT '{}',
  updatedAt TEXT NOT NULL,
  deletedAt TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  serverSeq INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (userId, tableName, recordId)
);
CREATE INDEX IF NOT EXISTS idx_records_pull ON records(userId, serverSeq);

-- Losing versions from last-write-wins conflicts, kept for support recovery.
CREATE TABLE IF NOT EXISTS record_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL,
  tableName TEXT NOT NULL,
  recordId TEXT NOT NULL,
  payloadJson TEXT NOT NULL DEFAULT '{}',
  updatedAt TEXT NOT NULL,
  deletedAt TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  reason TEXT NOT NULL DEFAULT 'overwritten',
  archivedAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_record_history_user
  ON record_history(userId, tableName, recordId);

-- Studio device passes linked to an account. account_id is nullable:
-- a device exists (anonymous Studio pass) before/without any account.
CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,
  account_id TEXT,
  platform TEXT,
  appVersion TEXT,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL,
  lastSeenAt TEXT,
  revokedAt TEXT
);
CREATE INDEX IF NOT EXISTS idx_devices_account ON devices(account_id);

-- Monotonic counters (record_seq for sync pull cursors).
CREATE TABLE IF NOT EXISTS cloud_meta (
  key TEXT PRIMARY KEY,
  value INTEGER NOT NULL DEFAULT 0
);

-- Owner announcements shown in the app (administrative notices / prompts).
-- target: 'all' | 'free' | 'inactive' (no sign-in for 14+ days).
CREATE TABLE IF NOT EXISTS announcements (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  target TEXT NOT NULL DEFAULT 'all',
  startsAt TEXT,
  endsAt TEXT,
  frequencyCap INTEGER NOT NULL DEFAULT 1,
  active INTEGER NOT NULL DEFAULT 1,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL
);

-- App-update prompt config (single row, id=1). This is about updating
-- the app version, not premium marketing.
-- urgency: 'optional' | 'recommended' | 'required' (required applies
-- below minSupportedVersion; the app enforces, the Worker just serves).
CREATE TABLE IF NOT EXISTS app_update_config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  latestVersion TEXT,
  minSupportedVersion TEXT,
  message TEXT,
  urgency TEXT NOT NULL DEFAULT 'optional',
  storeUrl TEXT,
  updatedAt TEXT
);

-- Exact usage counters in D1 (KV counters are eventually consistent and
-- can undercount under rapid-fire requests; these are the counters of
-- record for caps/billing groundwork). subjectType: 'global' | 'tailor'
-- (tailorId incl. device:<id>) ; kind: 'samples' | 'generations' |
-- 'refinements' | 'cache_hits' | 'fallbacks'.
CREATE TABLE IF NOT EXISTS usage_counters (
  subjectType TEXT NOT NULL,
  subjectId TEXT NOT NULL,
  day TEXT NOT NULL,
  kind TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  updatedAt TEXT NOT NULL,
  PRIMARY KEY (subjectType, subjectId, day, kind)
);

-- Owner feature flags (console toggles; app reads GET /v1/flags).
CREATE TABLE IF NOT EXISTS feature_flags (
  key TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 1,
  description TEXT NOT NULL DEFAULT '',
  updatedAt TEXT,
  updatedBy TEXT
);

-- Audit log: admin actions + auth events. Metadata only — never secrets,
-- never tailor record payloads.
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actorType TEXT NOT NULL,
  actorId TEXT,
  action TEXT NOT NULL,
  targetType TEXT,
  targetId TEXT,
  detailJson TEXT NOT NULL DEFAULT '{}',
  ip TEXT,
  createdAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(createdAt);
CREATE INDEX IF NOT EXISTS idx_audit_action ON audit_log(action);
