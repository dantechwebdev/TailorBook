import * as SQLite from 'expo-sqlite';
import * as FileSystem from 'expo-file-system/legacy';
import { Customer, Job, Measurements, AppNotification, TailorSettings, JobReminder, ScratchNote, JobImage, StudioConcept, StudioChatMessageRecord, StudioChatThreadRecord } from '../types';
import {
  OutboxEntry,
  OutboxOperation,
  SyncTableName,
  makeOutboxEntry,
  remoteKeyFromUri,
  remoteKeyForBase64,
  splitSettings,
  touchesProfileSettings,
} from '../services/sync/syncLogic';
import {
  applyApproval,
  applyUnapprove,
  changedJobImages,
} from '../services/studio/approvalLogic';

// ─── Database Singleton ────────────────────────────────────────────────────────

let db: SQLite.SQLiteDatabase | null = null;

export async function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (!db) {
    db = await SQLite.openDatabaseAsync('tailorbook.db');
    await initializeDatabase(db);
  }
  return db;
}

// ─── Sync groundwork (Phase A, invisible) ─────────────────────────────────────
// Every syncable table carries updatedAt + deletedAt (tombstone). Deletes are
// soft: the row stays, queries hide it, and a delete entry lands in
// sync_outbox in the SAME transaction as the data write, compacted to the
// latest state per record. Signed out, the outbox simply waits; creating an
// account drains it as the first safe copy online. Notifications stay
// device-local and never enter the outbox.

const SYNC_SEEDED_KEY = 'syncOutboxSeeded';

function nowIso(): string {
  return new Date().toISOString();
}

const PRIMARY_KEY: Partial<Record<SyncTableName, string>> = {
  studio_chat_threads: 'threadKey',
};

async function appendOutbox(
  database: SQLite.SQLiteDatabase,
  tableName: SyncTableName,
  recordId: string,
  operation: OutboxOperation,
  payload: unknown
): Promise<void> {
  const entry = makeOutboxEntry(tableName, recordId, operation, payload);
  // Compaction: only the latest state per record is ever kept.
  await database.runAsync(
    'DELETE FROM sync_outbox WHERE tableName = ? AND recordId = ?',
    [tableName, recordId]
  );
  await database.runAsync(
    `INSERT INTO sync_outbox (id, tableName, recordId, operation, payloadJson, createdAt, attempts)
     VALUES (?, ?, ?, ?, ?, ?, 0)`,
    [entry.id, entry.tableName, entry.recordId, entry.operation, entry.payloadJson, entry.createdAt]
  );
}

/** Append an outbox entry carrying the row exactly as stored. */
async function appendOutboxForRow(
  database: SQLite.SQLiteDatabase,
  tableName: SyncTableName,
  recordId: string,
  operation: OutboxOperation
): Promise<void> {
  const pk = PRIMARY_KEY[tableName] ?? 'id';
  const row = await database.getFirstAsync<any>(
    `SELECT * FROM ${tableName} WHERE ${pk} = ?`, [recordId]
  );
  await appendOutbox(database, tableName, recordId, operation, row ?? { id: recordId });
}

/**
 * Soft-delete every live row matching `where`, appending a tombstone entry
 * per record. Returns the ids that were deleted.
 */
async function softDeleteWhere(
  database: SQLite.SQLiteDatabase,
  tableName: SyncTableName,
  where: string,
  params: (string | number | null)[],
  deletedAt: string
): Promise<string[]> {
  const pk = PRIMARY_KEY[tableName] ?? 'id';
  const rows = await database.getAllAsync<any>(
    `SELECT ${pk} AS pk FROM ${tableName} WHERE (${where}) AND deletedAt IS NULL`, params
  );
  if (rows.length === 0) return [];
  await database.runAsync(
    `UPDATE ${tableName} SET deletedAt = ?, updatedAt = ? WHERE (${where}) AND deletedAt IS NULL`,
    [deletedAt, deletedAt, ...params]
  );
  const ids: string[] = [];
  for (const row of rows) {
    const recordId = String(row.pk);
    ids.push(recordId);
    await appendOutbox(database, tableName, recordId, 'delete', {
      id: recordId, deletedAt, updatedAt: deletedAt,
    });
  }
  return ids;
}

/**
 * Seed the outbox with a snapshot entry per existing record, so an account
 * created later receives the tailor's full history, not just new edits.
 * Runs once after the Phase A update, and again after a restore.
 */
export async function reseedOutbox(database: SQLite.SQLiteDatabase): Promise<void> {
  await database.runAsync('DELETE FROM sync_outbox');
  const tables: SyncTableName[] = [
    'customers', 'measurements', 'jobs', 'job_reminders', 'scratch_notes',
    'job_images', 'studio_concepts', 'studio_chat_messages', 'studio_chat_threads',
  ];
  for (const tableName of tables) {
    const pk = PRIMARY_KEY[tableName] ?? 'id';
    const rows = await database.getAllAsync<any>(`SELECT * FROM ${tableName}`);
    for (const row of rows) {
      await appendOutbox(
        database, tableName, String(row[pk]),
        row.deletedAt ? 'delete' : 'create', row
      );
    }
  }
  const settingsRows = await database.getAllAsync<{ key: string; value: string }>(
    'SELECT key, value FROM settings'
  );
  const all: Record<string, string> = {};
  settingsRows.forEach((r) => { all[r.key] = r.value; });
  const { profile } = splitSettings(all);
  if (Object.keys(profile).length > 0) {
    await appendOutbox(database, 'settings', 'profile', 'update', { id: 'profile', ...profile });
  }
  await database.runAsync(
    'INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [SYNC_SEEDED_KEY, '1']
  );
}

// ─── Outbox access (account save-online drain) ────────────────────────────────

export async function getOutboxEntries(limit = 200): Promise<OutboxEntry[]> {
  const database = await getDatabase();
  const safeLimit = Math.max(1, Math.min(1000, Math.floor(limit) || 200));
  return database.getAllAsync<OutboxEntry>(
    'SELECT * FROM sync_outbox ORDER BY createdAt ASC LIMIT ?', [safeLimit]
  );
}

export async function countOutboxEntries(): Promise<number> {
  const database = await getDatabase();
  const row = await database.getFirstAsync<{ count: number }>(
    'SELECT COUNT(*) AS count FROM sync_outbox'
  );
  return row?.count ?? 0;
}

/** Remove entries the account service confirmed. Ids only — an entry that
 *  was compacted into a newer one mid-save keeps its new id and survives. */
export async function removeOutboxEntries(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const database = await getDatabase();
  await database.withTransactionAsync(async () => {
    for (const id of ids) {
      await database.runAsync('DELETE FROM sync_outbox WHERE id = ?', [id]);
    }
  });
}

export async function markOutboxAttempts(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const database = await getDatabase();
  await database.withTransactionAsync(async () => {
    for (const id of ids) {
      await database.runAsync(
        'UPDATE sync_outbox SET attempts = attempts + 1 WHERE id = ?', [id]
      );
    }
  });
}

// ─── Schema Initialization ────────────────────────────────────────────────────

async function initializeDatabase(database: SQLite.SQLiteDatabase): Promise<void> {
  await database.execAsync(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS customers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      phone TEXT NOT NULL,
      whatsappPhone TEXT,
      notes TEXT,
      avatar TEXT,
      remoteKey TEXT,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
      deletedAt TEXT
    );

    CREATE TABLE IF NOT EXISTS measurements (
      id TEXT PRIMARY KEY,
      customerId TEXT NOT NULL,
      template TEXT NOT NULL,
      data TEXT NOT NULL,
      label TEXT,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
      deletedAt TEXT,
      FOREIGN KEY (customerId) REFERENCES customers(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS jobs (
      id TEXT PRIMARY KEY,
      customerId TEXT NOT NULL,
      customerName TEXT NOT NULL,
      customerPhone TEXT,
      outfitType TEXT NOT NULL,
      style TEXT,
      fabric TEXT,
      deliveryDate TEXT NOT NULL,
      deliveryType TEXT NOT NULL DEFAULT 'pickup',
      deliveryAddress TEXT,
      price REAL NOT NULL DEFAULT 0,
      deposit REAL NOT NULL DEFAULT 0,
      balance REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'Pending',
      measurementId TEXT,
      samplePhotoUri TEXT,
      photoUris TEXT,
      photoRemoteKeys TEXT,
      notes TEXT,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
      deletedAt TEXT,
      FOREIGN KEY (customerId) REFERENCES customers(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      jobId TEXT,
      customerId TEXT,
      read INTEGER NOT NULL DEFAULT 0,
      createdAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_jobs_customerId ON jobs(customerId);
    CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status);
    CREATE INDEX IF NOT EXISTS idx_jobs_deliveryDate ON jobs(deliveryDate);
    CREATE INDEX IF NOT EXISTS idx_measurements_customerId ON measurements(customerId);
    CREATE INDEX IF NOT EXISTS idx_notifications_read ON notifications(read);

    CREATE TABLE IF NOT EXISTS job_reminders (
      id TEXT PRIMARY KEY,
      jobId TEXT NOT NULL,
      scheduledAt TEXT NOT NULL,
      label TEXT NOT NULL DEFAULT '',
      daysBefore INTEGER,
      repeatEvery INTEGER NOT NULL DEFAULT 0,
      notifIdentifier TEXT,
      createdAt TEXT NOT NULL,
      updatedAt TEXT,
      deletedAt TEXT,
      FOREIGN KEY (jobId) REFERENCES jobs(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_job_reminders_jobId ON job_reminders(jobId);

    CREATE TABLE IF NOT EXISTS scratch_notes (
      id TEXT PRIMARY KEY,
      text TEXT NOT NULL,
      title TEXT,
      content TEXT,
      noteType TEXT,
      payload TEXT,
      reminderAt TEXT,
      notifIdentifier TEXT,
      isDone INTEGER NOT NULL DEFAULT 0,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
      deletedAt TEXT
    );

    CREATE TABLE IF NOT EXISTS job_images (
      id TEXT PRIMARY KEY,
      jobId TEXT NOT NULL,
      category TEXT NOT NULL,
      uri TEXT NOT NULL,
      remoteKey TEXT,
      caption TEXT,
      sourceConceptId TEXT,
      isApproved INTEGER NOT NULL DEFAULT 0,
      approvedAt TEXT,
      createdAt TEXT NOT NULL,
      updatedAt TEXT,
      deletedAt TEXT,
      FOREIGN KEY (jobId) REFERENCES jobs(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_job_images_jobId ON job_images(jobId);

    CREATE TABLE IF NOT EXISTS studio_concepts (
      id TEXT PRIMARY KEY,
      jobId TEXT,
      customerId TEXT,
      parentConceptId TEXT,
      prompt TEXT NOT NULL,
      images TEXT NOT NULL,
      outfitType TEXT,
      colorNotes TEXT,
      embroideryNotes TEXT,
      fabricNotes TEXT,
      styleMode TEXT,
      createdAt TEXT NOT NULL,
      status TEXT DEFAULT 'draft',
      favourite INTEGER DEFAULT 0,
      colour TEXT,
      occasion TEXT,
      briefJson TEXT,
      selectedImageId TEXT,
      updatedAt TEXT,
      deletedAt TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_studio_concepts_jobId ON studio_concepts(jobId);
    CREATE INDEX IF NOT EXISTS idx_studio_concepts_customerId ON studio_concepts(customerId);

    CREATE TABLE IF NOT EXISTS studio_chat_messages (
      id TEXT PRIMARY KEY,
      threadKey TEXT NOT NULL,
      role TEXT NOT NULL,
      kind TEXT NOT NULL,
      text TEXT NOT NULL,
      conceptId TEXT,
      imageUri TEXT,
      payloadJson TEXT,
      remoteKey TEXT,
      createdAt TEXT NOT NULL,
      updatedAt TEXT,
      deletedAt TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_studio_chat_thread ON studio_chat_messages(threadKey, createdAt);

    CREATE TABLE IF NOT EXISTS studio_chat_threads (
      threadKey TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      saved INTEGER NOT NULL DEFAULT 0,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
      deletedAt TEXT
    );

    CREATE TABLE IF NOT EXISTS sync_outbox (
      id TEXT PRIMARY KEY,
      tableName TEXT NOT NULL,
      recordId TEXT NOT NULL,
      operation TEXT NOT NULL,
      payloadJson TEXT NOT NULL,
      createdAt TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      UNIQUE(tableName, recordId)
    );

    CREATE INDEX IF NOT EXISTS idx_sync_outbox_createdAt ON sync_outbox(createdAt);
  `);

  await runMigrations(database);
}

async function runMigrations(database: SQLite.SQLiteDatabase): Promise<void> {
  const migrations = [
    `ALTER TABLE jobs ADD COLUMN deliveryType TEXT NOT NULL DEFAULT 'pickup'`,
    `ALTER TABLE jobs ADD COLUMN deliveryAddress TEXT`,
    `ALTER TABLE jobs ADD COLUMN customerPhone TEXT`,
    `ALTER TABLE customers ADD COLUMN whatsappPhone TEXT`,
    `ALTER TABLE jobs ADD COLUMN photoUris TEXT`,
    // Tailor Studio pilot: concept status / favourite / brief fields.
    // Existing concepts read back as status 'draft', favourite 0.
    `ALTER TABLE studio_concepts ADD COLUMN status TEXT DEFAULT 'draft'`,
    `ALTER TABLE studio_concepts ADD COLUMN favourite INTEGER DEFAULT 0`,
    `ALTER TABLE studio_concepts ADD COLUMN colour TEXT`,
    `ALTER TABLE studio_concepts ADD COLUMN occasion TEXT`,
    `ALTER TABLE studio_concepts ADD COLUMN briefJson TEXT`,
    `ALTER TABLE studio_concepts ADD COLUMN selectedImageId TEXT`,
    `ALTER TABLE scratch_notes ADD COLUMN title TEXT`,
    `ALTER TABLE scratch_notes ADD COLUMN content TEXT`,
    `ALTER TABLE scratch_notes ADD COLUMN noteType TEXT`,
    `ALTER TABLE scratch_notes ADD COLUMN payload TEXT`,
    `CREATE TABLE IF NOT EXISTS studio_chat_messages (id TEXT PRIMARY KEY, threadKey TEXT NOT NULL, role TEXT NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL, conceptId TEXT, imageUri TEXT, payloadJson TEXT, createdAt TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS studio_chat_threads (threadKey TEXT PRIMARY KEY, title TEXT NOT NULL, saved INTEGER NOT NULL DEFAULT 0, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL)`,
    // Phase A cloud groundwork: tombstones, missing updatedAt, media keys.
    // Additive only — existing records and ids are never rewritten.
    `ALTER TABLE customers ADD COLUMN remoteKey TEXT`,
    `ALTER TABLE customers ADD COLUMN deletedAt TEXT`,
    `ALTER TABLE measurements ADD COLUMN deletedAt TEXT`,
    `ALTER TABLE jobs ADD COLUMN photoRemoteKeys TEXT`,
    `ALTER TABLE jobs ADD COLUMN deletedAt TEXT`,
    `ALTER TABLE job_reminders ADD COLUMN updatedAt TEXT`,
    `ALTER TABLE job_reminders ADD COLUMN deletedAt TEXT`,
    `ALTER TABLE scratch_notes ADD COLUMN deletedAt TEXT`,
    `ALTER TABLE job_images ADD COLUMN remoteKey TEXT`,
    `ALTER TABLE job_images ADD COLUMN updatedAt TEXT`,
    `ALTER TABLE job_images ADD COLUMN deletedAt TEXT`,
    // Approved-design lock: one chosen design per job. Additive;
    // legacy approved_design rows are backfilled below.
    `ALTER TABLE job_images ADD COLUMN isApproved INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE job_images ADD COLUMN approvedAt TEXT`,
    `ALTER TABLE studio_concepts ADD COLUMN updatedAt TEXT`,
    `ALTER TABLE studio_concepts ADD COLUMN deletedAt TEXT`,
    `ALTER TABLE studio_chat_messages ADD COLUMN remoteKey TEXT`,
    `ALTER TABLE studio_chat_messages ADD COLUMN updatedAt TEXT`,
    `ALTER TABLE studio_chat_messages ADD COLUMN deletedAt TEXT`,
    `ALTER TABLE studio_chat_threads ADD COLUMN deletedAt TEXT`,
    `CREATE TABLE IF NOT EXISTS sync_outbox (id TEXT PRIMARY KEY, tableName TEXT NOT NULL, recordId TEXT NOT NULL, operation TEXT NOT NULL, payloadJson TEXT NOT NULL, createdAt TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, UNIQUE(tableName, recordId))`,
    `CREATE INDEX IF NOT EXISTS idx_sync_outbox_createdAt ON sync_outbox(createdAt)`,
  ];
  for (const sql of migrations) {
    try { await database.execAsync(sql); } catch (_) {}
  }
  // Backfill updatedAt where the column is new, then seed the outbox once
  // with the tailor's existing history (see reseedOutbox).
  for (const table of ['job_reminders', 'job_images', 'studio_concepts', 'studio_chat_messages']) {
    try {
      await database.execAsync(
        `UPDATE ${table} SET updatedAt = createdAt WHERE updatedAt IS NULL`
      );
    } catch (_) {}
  }
  // Backfill the approved-design lock for jobs approved before it
  // existed: newest approved_design row per job becomes the locked
  // one, older ones step back to plain concepts. Runs only where no
  // locked row exists yet, so it is safe on every launch.
  try {
    const legacy = await database.getAllAsync<{ id: string; jobId: string; createdAt: string }>(
      `SELECT id, jobId, createdAt FROM job_images
       WHERE category = 'approved_design' AND deletedAt IS NULL
         AND jobId NOT IN (
           SELECT jobId FROM job_images WHERE isApproved = 1 AND deletedAt IS NULL
         )
       ORDER BY createdAt DESC`
    );
    const seenJobs = new Set<string>();
    for (const row of legacy) {
      if (!seenJobs.has(row.jobId)) {
        seenJobs.add(row.jobId);
        await database.runAsync(
          'UPDATE job_images SET isApproved = 1, approvedAt = ? WHERE id = ?',
          [row.createdAt, row.id]
        );
      } else {
        await database.runAsync(
          "UPDATE job_images SET category = 'ai_concept' WHERE id = ?",
          [row.id]
        );
      }
    }
  } catch (_) {}
  try {
    const seeded = await database.getFirstAsync<{ value: string }>(
      'SELECT value FROM settings WHERE key = ?', [SYNC_SEEDED_KEY]
    );
    if (!seeded) {
      await database.withTransactionAsync(async () => {
        await reseedOutbox(database);
      });
    }
  } catch (_) {
    // Seeding is groundwork, never a reason the app fails to open; it
    // retries on next launch because the flag was not written.
  }
}

// ─── Row Parser ───────────────────────────────────────────────────────────────

function parseJobRow(row: any): Job {
  let photoUris: string[] = [];
  if (row.photoUris) {
    try { photoUris = JSON.parse(row.photoUris); } catch (_) {}
  } else if (row.samplePhotoUri) {
    photoUris = [row.samplePhotoUri];
  }
  let photoRemoteKeys: (string | null)[] | undefined;
  if (row.photoRemoteKeys) {
    try {
      const parsed = JSON.parse(row.photoRemoteKeys);
      if (Array.isArray(parsed)) photoRemoteKeys = parsed;
    } catch (_) {}
  }
  if (!photoRemoteKeys && photoUris.length) {
    photoRemoteKeys = photoUris.map((uri) => remoteKeyFromUri(uri));
  }
  const rest = { ...row };
  delete rest.samplePhotoUri;
  delete rest.photoRemoteKeys;
  return { ...rest, photoUris, photoRemoteKeys };
}

function photoRemoteKeysJson(job: Job): string | null {
  const uris = job.photoUris ?? [];
  if (!uris.length) return null;
  const keys = uris.map((uri, i) => job.photoRemoteKeys?.[i] ?? remoteKeyFromUri(uri));
  return JSON.stringify(keys);
}

// ─── Settings Operations ──────────────────────────────────────────────────────
// Profile keys (shop identity) queue for the account; device keys (theme,
// reminder switches, onboarding) stay on this phone. See splitSettings.

const DEFAULT_SETTINGS: TailorSettings = {
  tailorName: '',
  shopName: '',
  phone: '',
  location: '',
  currency: '₦',
  workDays: '["Mon","Tue","Wed","Thu","Fri","Sat"]',
  defaultApparel: '',
  onboardingComplete: '0',
  profilePhotoUri: '',
};

// Returns EVERY stored key over the defaults. The previous hand-listed
// return silently dropped appearance / notificationsEnabled / lastBackupAt
// on every restart — the theme selection never survived relaunch.
export async function getSettings(): Promise<TailorSettings> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<{ key: string; value: string }>(
    'SELECT key, value FROM settings'
  );
  const map: Record<string, string> = {};
  rows.forEach((r) => { map[r.key] = r.value; });
  return { ...DEFAULT_SETTINGS, ...map } as TailorSettings;
}

export async function saveSettings(settings: Partial<TailorSettings>): Promise<void> {
  const database = await getDatabase();
  await database.withTransactionAsync(async () => {
    for (const [key, value] of Object.entries(settings)) {
      if (value === undefined) continue; // never persist the string "undefined"
      await database.runAsync(
        'INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)',
        [key, String(value)]
      );
    }
    if (touchesProfileSettings(settings as Record<string, unknown>)) {
      const rows = await database.getAllAsync<{ key: string; value: string }>(
        'SELECT key, value FROM settings'
      );
      const all: Record<string, string> = {};
      rows.forEach((r) => { all[r.key] = r.value; });
      const { profile } = splitSettings(all);
      await appendOutbox(database, 'settings', 'profile', 'update', {
        id: 'profile', ...profile,
      });
    }
  });
}

// ─── Customer Operations ──────────────────────────────────────────────────────

export async function getAllCustomers(): Promise<Customer[]> {
  const database = await getDatabase();
  return database.getAllAsync<Customer>(
    'SELECT * FROM customers WHERE deletedAt IS NULL ORDER BY name ASC'
  );
}

export async function getCustomerById(id: string): Promise<Customer | null> {
  const database = await getDatabase();
  const result = await database.getFirstAsync<Customer>(
    'SELECT * FROM customers WHERE id = ? AND deletedAt IS NULL', [id]
  );
  return result || null;
}

export async function createCustomer(customer: Customer): Promise<void> {
  const database = await getDatabase();
  await database.withTransactionAsync(async () => {
    await database.runAsync(
      `INSERT INTO customers (id, name, phone, whatsappPhone, notes, avatar, remoteKey, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        customer.id, customer.name, customer.phone,
        customer.whatsappPhone || null, customer.notes || null,
        customer.avatar || null,
        customer.remoteKey ?? remoteKeyFromUri(customer.avatar),
        customer.createdAt, customer.updatedAt,
      ]
    );
    await appendOutboxForRow(database, 'customers', customer.id, 'create');
  });
}

export async function updateCustomer(customer: Customer): Promise<void> {
  const database = await getDatabase();
  await database.withTransactionAsync(async () => {
    await database.runAsync(
      `UPDATE customers SET name=?, phone=?, whatsappPhone=?, notes=?, avatar=?, remoteKey=?, updatedAt=?
       WHERE id=? AND deletedAt IS NULL`,
      [
        customer.name, customer.phone, customer.whatsappPhone || null,
        customer.notes || null, customer.avatar || null,
        customer.remoteKey ?? remoteKeyFromUri(customer.avatar),
        customer.updatedAt, customer.id,
      ]
    );
    await appendOutboxForRow(database, 'customers', customer.id, 'update');
  });
}

export async function deleteCustomer(id: string): Promise<void> {
  const database = await getDatabase();
  const deletedAt = nowIso();
  await database.withTransactionAsync(async () => {
    // Same cascade the foreign keys used to do, now as tombstones:
    // measurements, jobs, and those jobs' reminders and photos.
    const jobRows = await database.getAllAsync<{ id: string }>(
      'SELECT id FROM jobs WHERE customerId = ? AND deletedAt IS NULL', [id]
    );
    for (const job of jobRows) {
      await softDeleteWhere(database, 'job_reminders', 'jobId = ?', [job.id], deletedAt);
      await softDeleteWhere(database, 'job_images', 'jobId = ?', [job.id], deletedAt);
    }
    await softDeleteWhere(database, 'jobs', 'customerId = ?', [id], deletedAt);
    await softDeleteWhere(database, 'measurements', 'customerId = ?', [id], deletedAt);
    await softDeleteWhere(database, 'customers', 'id = ?', [id], deletedAt);
  });
}

export async function searchCustomers(query: string): Promise<Customer[]> {
  const database = await getDatabase();
  const pattern = `%${query}%`;
  return database.getAllAsync<Customer>(
    `SELECT * FROM customers
     WHERE deletedAt IS NULL AND (name LIKE ? OR phone LIKE ?) ORDER BY name ASC`,
    [pattern, pattern]
  );
}

// ─── Job Operations ───────────────────────────────────────────────────────────

export async function getAllJobs(): Promise<Job[]> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<any>(
    'SELECT * FROM jobs WHERE deletedAt IS NULL ORDER BY deliveryDate ASC'
  );
  return rows.map(parseJobRow);
}

export async function getJobsByCustomer(customerId: string): Promise<Job[]> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<any>(
    `SELECT * FROM jobs WHERE customerId = ? AND deletedAt IS NULL
     ORDER BY createdAt DESC`, [customerId]
  );
  return rows.map(parseJobRow);
}

export async function getJobById(id: string): Promise<Job | null> {
  const database = await getDatabase();
  const row = await database.getFirstAsync<any>(
    'SELECT * FROM jobs WHERE id = ? AND deletedAt IS NULL', [id]
  );
  return row ? parseJobRow(row) : null;
}

export async function createJob(job: Job): Promise<void> {
  const database = await getDatabase();
  await database.withTransactionAsync(async () => {
    await database.runAsync(
      `INSERT INTO jobs (id, customerId, customerName, customerPhone, outfitType, style, fabric,
        deliveryDate, deliveryType, deliveryAddress, price, deposit, balance, status,
        measurementId, photoUris, photoRemoteKeys, notes, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        job.id, job.customerId, job.customerName, job.customerPhone || null,
        job.outfitType, job.style || null, job.fabric || null,
        job.deliveryDate, job.deliveryType || 'pickup', job.deliveryAddress || null,
        job.price, job.deposit, job.balance, job.status,
        job.measurementId || null,
        job.photoUris?.length ? JSON.stringify(job.photoUris) : null,
        photoRemoteKeysJson(job),
        job.notes || null, job.createdAt, job.updatedAt,
      ]
    );
    await appendOutboxForRow(database, 'jobs', job.id, 'create');
  });
}

export async function updateJob(job: Job): Promise<void> {
  const database = await getDatabase();
  await database.withTransactionAsync(async () => {
    await database.runAsync(
      `UPDATE jobs SET customerId=?, customerName=?, customerPhone=?, outfitType=?, style=?,
        fabric=?, deliveryDate=?, deliveryType=?, deliveryAddress=?, price=?, deposit=?,
        balance=?, status=?, measurementId=?, photoUris=?, photoRemoteKeys=?, notes=?, updatedAt=?
       WHERE id=? AND deletedAt IS NULL`,
      [
        job.customerId, job.customerName, job.customerPhone || null,
        job.outfitType, job.style || null, job.fabric || null,
        job.deliveryDate, job.deliveryType || 'pickup', job.deliveryAddress || null,
        job.price, job.deposit, job.balance, job.status,
        job.measurementId || null,
        job.photoUris?.length ? JSON.stringify(job.photoUris) : null,
        photoRemoteKeysJson(job),
        job.notes || null, job.updatedAt, job.id,
      ]
    );
    await appendOutboxForRow(database, 'jobs', job.id, 'update');
  });
}

export async function updateJobStatus(id: string, status: string, updatedAt: string): Promise<void> {
  const database = await getDatabase();
  await database.withTransactionAsync(async () => {
    await database.runAsync(
      'UPDATE jobs SET status = ?, updatedAt = ? WHERE id = ? AND deletedAt IS NULL',
      [status, updatedAt, id]
    );
    await appendOutboxForRow(database, 'jobs', id, 'update');
  });
}

export async function deleteJob(id: string): Promise<void> {
  const database = await getDatabase();
  const deletedAt = nowIso();
  await database.withTransactionAsync(async () => {
    await softDeleteWhere(database, 'job_reminders', 'jobId = ?', [id], deletedAt);
    await softDeleteWhere(database, 'job_images', 'jobId = ?', [id], deletedAt);
    await softDeleteWhere(database, 'jobs', 'id = ?', [id], deletedAt);
  });
}

export async function getJobsDueToday(): Promise<Job[]> {
  const database = await getDatabase();
  const today = getTodayLocal();
  const rows = await database.getAllAsync<any>(
    `SELECT * FROM jobs WHERE deletedAt IS NULL AND DATE(deliveryDate) = ?
     AND status NOT IN ('Delivered') ORDER BY deliveryDate ASC`,
    [today]
  );
  return rows.map(parseJobRow);
}

export async function getOverdueJobs(): Promise<Job[]> {
  const database = await getDatabase();
  const today = getTodayLocal();
  const rows = await database.getAllAsync<any>(
    `SELECT * FROM jobs WHERE deletedAt IS NULL AND DATE(deliveryDate) < ?
     AND status NOT IN ('Delivered', 'Ready') ORDER BY deliveryDate ASC`,
    [today]
  );
  return rows.map(parseJobRow);
}

export async function getPendingJobs(): Promise<Job[]> {
  const database = await getDatabase();
  const today = getTodayLocal();
  const rows = await database.getAllAsync<any>(
    `SELECT * FROM jobs WHERE deletedAt IS NULL AND status NOT IN ('Delivered')
     AND DATE(deliveryDate) >= ? ORDER BY deliveryDate ASC`,
    [today]
  );
  return rows.map(parseJobRow);
}

export async function getReadyJobs(): Promise<Job[]> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<any>(
    `SELECT * FROM jobs WHERE deletedAt IS NULL AND status = 'Ready'
     ORDER BY deliveryDate ASC`
  );
  return rows.map(parseJobRow);
}

export async function getRecentJobs(limit = 10): Promise<Job[]> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<any>(
    'SELECT * FROM jobs WHERE deletedAt IS NULL ORDER BY updatedAt DESC LIMIT ?', [limit]
  );
  return rows.map(parseJobRow);
}

export async function getPendingWaybills(): Promise<Job[]> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<any>(
    `SELECT * FROM jobs WHERE deletedAt IS NULL AND deliveryType = 'waybill'
     AND status = 'Ready' ORDER BY deliveryDate ASC`
  );
  return rows.map(parseJobRow);
}

export async function getOutstandingBalances(): Promise<Job[]> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<any>(
    `SELECT * FROM jobs WHERE deletedAt IS NULL AND status = 'Delivered' AND balance > 0
     ORDER BY updatedAt DESC`
  );
  return rows.map(parseJobRow);
}

export async function searchJobs(query: string): Promise<Job[]> {
  const database = await getDatabase();
  const pattern = `%${query}%`;
  const rows = await database.getAllAsync<any>(
    `SELECT * FROM jobs WHERE deletedAt IS NULL
     AND (customerName LIKE ? OR outfitType LIKE ? OR status LIKE ?)
     ORDER BY deliveryDate ASC`,
    [pattern, pattern, pattern]
  );
  return rows.map(parseJobRow);
}

// ─── Measurements Operations ──────────────────────────────────────────────────

export async function getMeasurementsByCustomer(customerId: string): Promise<Measurements[]> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<any>(
    `SELECT * FROM measurements WHERE customerId = ? AND deletedAt IS NULL
     ORDER BY createdAt DESC`, [customerId]
  );
  return rows.map((row) => ({
    ...row,
    data: (() => { try { return JSON.parse(row.data); } catch { return {}; } })(),
  }));
}

export async function getMeasurementById(id: string): Promise<Measurements | null> {
  const database = await getDatabase();
  const row = await database.getFirstAsync<any>(
    'SELECT * FROM measurements WHERE id = ? AND deletedAt IS NULL', [id]
  );
  if (!row) return null;
  return { ...row, data: (() => { try { return JSON.parse(row.data); } catch { return {}; } })() };
}

export async function createMeasurement(measurement: Measurements): Promise<void> {
  const database = await getDatabase();
  await database.withTransactionAsync(async () => {
    await database.runAsync(
      `INSERT INTO measurements (id, customerId, template, data, label, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        measurement.id, measurement.customerId, measurement.template,
        JSON.stringify(measurement.data), measurement.label || null,
        measurement.createdAt, measurement.updatedAt,
      ]
    );
    await appendOutboxForRow(database, 'measurements', measurement.id, 'create');
  });
}

export async function updateMeasurement(measurement: Measurements): Promise<void> {
  const database = await getDatabase();
  await database.withTransactionAsync(async () => {
    await database.runAsync(
      `UPDATE measurements SET template=?, data=?, label=?, updatedAt=?
       WHERE id=? AND deletedAt IS NULL`,
      [
        measurement.template, JSON.stringify(measurement.data),
        measurement.label || null, measurement.updatedAt, measurement.id,
      ]
    );
    await appendOutboxForRow(database, 'measurements', measurement.id, 'update');
  });
}

export async function deleteMeasurement(id: string): Promise<void> {
  const database = await getDatabase();
  await database.withTransactionAsync(async () => {
    await softDeleteWhere(database, 'measurements', 'id = ?', [id], nowIso());
  });
}

// ─── Notification Operations (device-local, never queued) ────────────────────

export async function getAllNotifications(): Promise<AppNotification[]> {
  const database = await getDatabase();
  const result = await database.getAllAsync<any>(
    'SELECT * FROM notifications ORDER BY createdAt DESC LIMIT 100'
  );
  return result.map((r) => ({ ...r, read: r.read === 1 }));
}

export async function getUnreadNotificationCount(): Promise<number> {
  const database = await getDatabase();
  const result = await database.getFirstAsync<{ count: number }>(
    'SELECT COUNT(*) as count FROM notifications WHERE read = 0'
  );
  return result?.count || 0;
}

export async function createNotification(notification: AppNotification): Promise<void> {
  const database = await getDatabase();
  await database.runAsync(
    `INSERT INTO notifications (id, type, title, message, jobId, customerId, read, createdAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      notification.id, notification.type, notification.title, notification.message,
      notification.jobId || null, notification.customerId || null,
      0, notification.createdAt,
    ]
  );
}

export async function markNotificationRead(id: string): Promise<void> {
  const database = await getDatabase();
  await database.runAsync('UPDATE notifications SET read = 1 WHERE id = ?', [id]);
}

export async function markAllNotificationsRead(): Promise<void> {
  const database = await getDatabase();
  await database.runAsync('UPDATE notifications SET read = 1');
}

export async function deleteNotificationsByJobId(jobId: string): Promise<void> {
  const database = await getDatabase();
  await database.runAsync(
    "DELETE FROM notifications WHERE jobId = ? AND type != 'system'",
    [jobId]
  );
}

// ─── Job Reminder Operations ──────────────────────────────────────────────────
// The reminder definition queues for the account; notifIdentifier is this
// phone's scheduling handle and is cleared on restore / other phones.

export async function getAllJobReminders(): Promise<JobReminder[]> {
  const database = await getDatabase();
  return database.getAllAsync<JobReminder>(
    'SELECT * FROM job_reminders WHERE deletedAt IS NULL ORDER BY scheduledAt ASC'
  );
}

export async function getJobRemindersByJob(jobId: string): Promise<JobReminder[]> {
  const database = await getDatabase();
  return database.getAllAsync<JobReminder>(
    `SELECT * FROM job_reminders WHERE jobId = ? AND deletedAt IS NULL
     ORDER BY scheduledAt ASC`, [jobId]
  );
}

export async function addJobReminderRecord(reminder: JobReminder): Promise<void> {
  const database = await getDatabase();
  await database.withTransactionAsync(async () => {
    await database.runAsync(
      `INSERT INTO job_reminders (id, jobId, scheduledAt, label, daysBefore, repeatEvery, notifIdentifier, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        reminder.id, reminder.jobId, reminder.scheduledAt,
        reminder.label || '', reminder.daysBefore ?? null,
        reminder.repeatEvery ?? 0, reminder.notifIdentifier || null,
        reminder.createdAt, reminder.updatedAt ?? reminder.createdAt,
      ]
    );
    await appendOutboxForRow(database, 'job_reminders', reminder.id, 'create');
  });
}

export async function deleteJobReminderRecord(id: string): Promise<void> {
  const database = await getDatabase();
  await database.withTransactionAsync(async () => {
    await softDeleteWhere(database, 'job_reminders', 'id = ?', [id], nowIso());
  });
}

export async function deleteAllJobRemindersForJob(jobId: string): Promise<void> {
  const database = await getDatabase();
  await database.withTransactionAsync(async () => {
    await softDeleteWhere(database, 'job_reminders', 'jobId = ?', [jobId], nowIso());
  });
}

// ─── Scratch Note Operations ──────────────────────────────────────────────────

export async function getAllScratchNotes(): Promise<ScratchNote[]> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<any>(
    'SELECT * FROM scratch_notes WHERE deletedAt IS NULL ORDER BY updatedAt DESC'
  );
  return rows.map((r) => ({ ...r, isDone: r.isDone === 1 }));
}

export async function createScratchNote(note: ScratchNote): Promise<void> {
  const database = await getDatabase();
  await database.withTransactionAsync(async () => {
    await database.runAsync(
      `INSERT INTO scratch_notes (id, text, title, content, noteType, payload, reminderAt, notifIdentifier, isDone, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [note.id, note.text, note.title ?? null, note.content ?? null, note.noteType ?? null, note.payload ?? null, note.reminderAt ?? null, note.notifIdentifier ?? null,
       note.isDone ? 1 : 0, note.createdAt, note.updatedAt]
    );
    await appendOutboxForRow(database, 'scratch_notes', note.id, 'create');
  });
}

export async function updateScratchNote(note: ScratchNote): Promise<void> {
  const database = await getDatabase();
  await database.withTransactionAsync(async () => {
    await database.runAsync(
      `UPDATE scratch_notes SET text=?, title=?, content=?, noteType=?, payload=?, reminderAt=?, notifIdentifier=?, isDone=?, updatedAt=?
       WHERE id=? AND deletedAt IS NULL`,
      [note.text, note.title ?? null, note.content ?? null, note.noteType ?? null, note.payload ?? null, note.reminderAt ?? null, note.notifIdentifier ?? null,
       note.isDone ? 1 : 0, note.updatedAt, note.id]
    );
    await appendOutboxForRow(database, 'scratch_notes', note.id, 'update');
  });
}

export async function deleteScratchNote(id: string): Promise<void> {
  const database = await getDatabase();
  await database.withTransactionAsync(async () => {
    await softDeleteWhere(database, 'scratch_notes', 'id = ?', [id], nowIso());
  });
}

// ─── Job Image Gallery Operations ─────────────────────────────────────────────
// Categorized images (customer photo, reference, AI concept, approved design,
// production photo, final delivery). Separate from the legacy `photoUris`
// column on jobs, which continues to work unmodified for existing data.

function normalizeJobImage(row: any): JobImage {
  return { ...row, isApproved: !!row.isApproved, approvedAt: row.approvedAt ?? null };
}

export async function getJobImages(jobId: string): Promise<JobImage[]> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<any>(
    `SELECT * FROM job_images WHERE jobId = ? AND deletedAt IS NULL
     ORDER BY isApproved DESC, createdAt DESC`,
    [jobId]
  );
  return rows.map(normalizeJobImage);
}

/** Content-hash key for a photo file, hashing the bytes when the file name
 *  does not already carry the hash. Null when the file cannot be read. */
async function hashPhotoFile(uri: string): Promise<string | null> {
  const fromName = remoteKeyFromUri(uri);
  if (fromName) return fromName;
  if (!uri.startsWith('file://')) return null;
  try {
    const base64 = await FileSystem.readAsStringAsync(uri, {
      encoding: FileSystem.EncodingType.Base64,
    });
    const ext = uri.split('?')[0].split('.').pop() || 'jpg';
    return remoteKeyForBase64(base64, ext);
  } catch {
    return null;
  }
}

export async function addJobImage(image: JobImage): Promise<void> {
  const remoteKey = image.remoteKey ?? (await hashPhotoFile(image.uri));
  const database = await getDatabase();
  await database.withTransactionAsync(async () => {
    await database.runAsync(
      `INSERT INTO job_images (id, jobId, category, uri, remoteKey, caption, sourceConceptId, isApproved, approvedAt, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [image.id, image.jobId, image.category, image.uri, remoteKey,
       image.caption ?? null, image.sourceConceptId ?? null,
       image.isApproved ? 1 : 0, image.approvedAt ?? null,
       image.createdAt, image.updatedAt ?? image.createdAt]
    );
    await appendOutboxForRow(database, 'job_images', image.id, 'create');
  });
}

export async function deleteJobImage(id: string): Promise<void> {
  const database = await getDatabase();
  await database.withTransactionAsync(async () => {
    await softDeleteWhere(database, 'job_images', 'id = ?', [id], nowIso());
  });
}

async function writeJobImageApproval(
  jobId: string,
  next: (images: JobImage[], now: string) => JobImage[]
): Promise<JobImage[]> {
  const database = await getDatabase();
  let result: JobImage[] = [];
  await database.withTransactionAsync(async () => {
    const rows = await database.getAllAsync<any>(
      'SELECT * FROM job_images WHERE jobId = ? AND deletedAt IS NULL',
      [jobId]
    );
    const before = rows.map(normalizeJobImage);
    const after = next(before, nowIso());
    for (const img of changedJobImages(before, after)) {
      await database.runAsync(
        `UPDATE job_images
         SET category = ?, isApproved = ?, approvedAt = ?, updatedAt = ?
         WHERE id = ?`,
        [img.category, img.isApproved ? 1 : 0, img.approvedAt ?? null, img.updatedAt ?? nowIso(), img.id]
      );
      await appendOutboxForRow(database, 'job_images', img.id, 'update');
    }
    result = after;
  });
  return result;
}

/**
 * Lock `imageId` as the job's one approved design, replacing any
 * previous approval in the same transaction (outbox included).
 */
export async function setApprovedJobImage(jobId: string, imageId: string): Promise<JobImage[]> {
  return writeJobImageApproval(jobId, (images, now) => applyApproval(images, imageId, now));
}

/** Remove approval; the picture stays on the job as a plain concept. */
export async function clearApprovedJobImage(jobId: string, imageId: string): Promise<JobImage[]> {
  return writeJobImageApproval(jobId, (images, now) => applyUnapprove(images, imageId, now));
}

// ─── Studio Concept Operations ────────────────────────────────────────────────
// AI-generated design concepts from TailorStudio. `images` is stored as a JSON
// blob since a concept can hold multiple generated variations at once.

export async function getStudioConceptsByJob(jobId: string): Promise<StudioConcept[]> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<any>(
    `SELECT * FROM studio_concepts WHERE jobId = ? AND deletedAt IS NULL
     ORDER BY createdAt DESC`,
    [jobId]
  );
  return rows.map(parseConceptRow);
}

export async function getStudioConceptsByCustomer(customerId: string): Promise<StudioConcept[]> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<any>(
    `SELECT * FROM studio_concepts WHERE customerId = ? AND deletedAt IS NULL
     ORDER BY createdAt DESC`,
    [customerId]
  );
  return rows.map(parseConceptRow);
}

export async function getStudioConceptById(id: string): Promise<StudioConcept | null> {
  const database = await getDatabase();
  const row = await database.getFirstAsync<any>(
    'SELECT * FROM studio_concepts WHERE id = ? AND deletedAt IS NULL', [id]
  );
  return row ? parseConceptRow(row) : null;
}

/** Every concept, newest first — for the Studio gallery / favourites view. */
export async function getAllStudioConcepts(limit = 100): Promise<StudioConcept[]> {
  const database = await getDatabase();
  const safeLimit = Math.max(1, Math.min(500, Math.floor(limit) || 100));
  const rows = await database.getAllAsync<any>(
    `SELECT * FROM studio_concepts WHERE deletedAt IS NULL
     ORDER BY createdAt DESC LIMIT ?`,
    [safeLimit]
  );
  return rows.map(parseConceptRow);
}

function withImageRemoteKeys(concept: StudioConcept): StudioConcept {
  return {
    ...concept,
    images: (concept.images ?? []).map((image) => ({
      ...image,
      remoteKey: image.remoteKey ?? remoteKeyFromUri(image.uri) ?? undefined,
    })),
  };
}

export async function createStudioConcept(conceptInput: StudioConcept): Promise<void> {
  const concept = withImageRemoteKeys(conceptInput);
  const database = await getDatabase();
  await database.withTransactionAsync(async () => {
    await database.runAsync(
      `INSERT INTO studio_concepts
        (id, jobId, customerId, parentConceptId, prompt, images, outfitType, colorNotes,
         embroideryNotes, fabricNotes, styleMode, createdAt,
         status, favourite, colour, occasion, briefJson, selectedImageId, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        concept.id, concept.jobId ?? null, concept.customerId ?? null, concept.parentConceptId ?? null,
        concept.prompt, JSON.stringify(concept.images),
        concept.outfitType ?? null, concept.colorNotes ?? null, concept.embroideryNotes ?? null,
        concept.fabricNotes ?? null, concept.styleMode ?? null, concept.createdAt,
        concept.status ?? 'draft', concept.favourite ? 1 : 0,
        concept.colour ?? null, concept.occasion ?? null,
        concept.briefJson ?? null, concept.selectedImageId ?? null,
        concept.updatedAt ?? concept.createdAt,
      ]
    );
    await appendOutboxForRow(database, 'studio_concepts', concept.id, 'create');
  });
}

/**
 * Patch a concept in place (status, favourite, selectedImageId, notes…).
 * Only fields present in `patch` are written; pass `undefined` explicitly
 * to clear a nullable field. Returns true when a row was updated.
 */
export async function updateStudioConcept(
  id: string,
  patch: Partial<Omit<StudioConcept, 'id' | 'createdAt'>>
): Promise<boolean> {
  const columns: Record<string, (c: StudioConcept) => string | number | null> = {
    jobId: (c) => c.jobId ?? null,
    customerId: (c) => c.customerId ?? null,
    parentConceptId: (c) => c.parentConceptId ?? null,
    prompt: (c) => c.prompt,
    images: (c) => JSON.stringify(withImageRemoteKeys(c).images ?? []),
    outfitType: (c) => c.outfitType ?? null,
    colorNotes: (c) => c.colorNotes ?? null,
    embroideryNotes: (c) => c.embroideryNotes ?? null,
    fabricNotes: (c) => c.fabricNotes ?? null,
    styleMode: (c) => c.styleMode ?? null,
    status: (c) => c.status ?? 'draft',
    favourite: (c) => (c.favourite ? 1 : 0),
    colour: (c) => c.colour ?? null,
    occasion: (c) => c.occasion ?? null,
    briefJson: (c) => c.briefJson ?? null,
    selectedImageId: (c) => c.selectedImageId ?? null,
  };
  const sets: string[] = [];
  const values: (string | number | null)[] = [];
  for (const [field, toValue] of Object.entries(columns)) {
    if (field in patch) {
      sets.push(`${field} = ?`);
      values.push(toValue(patch as StudioConcept));
    }
  }
  if (sets.length === 0) return false;
  sets.push('updatedAt = ?');
  values.push(nowIso());
  const database = await getDatabase();
  let changed = false;
  await database.withTransactionAsync(async () => {
    const result = await database.runAsync(
      `UPDATE studio_concepts SET ${sets.join(', ')} WHERE id = ? AND deletedAt IS NULL`,
      [...values, id]
    );
    changed = result.changes > 0;
    if (changed) await appendOutboxForRow(database, 'studio_concepts', id, 'update');
  });
  return changed;
}

/** Delete a concept row. Image files on disk are the caller's to clean up. */
export async function deleteStudioConcept(id: string): Promise<boolean> {
  const database = await getDatabase();
  let changed = false;
  await database.withTransactionAsync(async () => {
    const ids = await softDeleteWhere(database, 'studio_concepts', 'id = ?', [id], nowIso());
    changed = ids.length > 0;
  });
  return changed;
}

const CONCEPT_STATUSES = ['draft', 'sent', 'approved', 'changes_requested'] as const;

function parseConceptRow(row: any): StudioConcept {
  let images: StudioConcept['images'] = [];
  try {
    const parsed = JSON.parse(row.images);
    if (Array.isArray(parsed)) images = parsed;
  } catch (_) {}
  return {
    id: row.id,
    jobId: row.jobId ?? undefined,
    customerId: row.customerId ?? undefined,
    parentConceptId: row.parentConceptId ?? undefined,
    prompt: row.prompt,
    images,
    outfitType: row.outfitType ?? undefined,
    colorNotes: row.colorNotes ?? undefined,
    embroideryNotes: row.embroideryNotes ?? undefined,
    fabricNotes: row.fabricNotes ?? undefined,
    styleMode: row.styleMode ?? undefined,
    createdAt: row.createdAt,
    status: CONCEPT_STATUSES.includes(row.status) ? row.status : 'draft',
    favourite: row.favourite === 1 || row.favourite === true,
    colour: row.colour ?? undefined,
    occasion: row.occasion ?? undefined,
    briefJson: row.briefJson ?? undefined,
    selectedImageId: row.selectedImageId ?? undefined,
    updatedAt: row.updatedAt ?? row.createdAt,
    deletedAt: row.deletedAt ?? null,
  };
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function getTodayLocal(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// ─── Studio Chat Thread Operations ────────────────────────────────────────────
// The conversation IS the brief: messages persist per job (or free thread)
// so reopening Studio resumes exactly where the tailor left off.

export async function getStudioChatMessages(threadKey: string): Promise<StudioChatMessageRecord[]> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<any>(
    `SELECT * FROM studio_chat_messages
     WHERE threadKey = ? AND deletedAt IS NULL ORDER BY createdAt ASC, rowid ASC`,
    [threadKey]
  );
  return rows.map((row: any) => ({
    id: row.id,
    threadKey: row.threadKey,
    role: row.role === 'tailor' ? 'tailor' : 'ai',
    kind: ['text', 'understanding', 'samples', 'error', 'photo'].includes(row.kind) ? row.kind : 'text',
    text: row.text ?? '',
    conceptId: row.conceptId ?? undefined,
    imageUri: row.imageUri ?? undefined,
    payloadJson: row.payloadJson ?? undefined,
    remoteKey: row.remoteKey ?? undefined,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt ?? row.createdAt,
    deletedAt: row.deletedAt ?? null,
  }));
}

export async function addStudioChatMessage(message: StudioChatMessageRecord): Promise<void> {
  const database = await getDatabase();
  await database.withTransactionAsync(async () => {
    const existing = await database.getFirstAsync<{ id: string }>(
      'SELECT id FROM studio_chat_messages WHERE id = ?', [message.id]
    );
    await database.runAsync(
      `INSERT OR REPLACE INTO studio_chat_messages
        (id, threadKey, role, kind, text, conceptId, imageUri, payloadJson, remoteKey, createdAt, updatedAt, deletedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
      [message.id, message.threadKey, message.role, message.kind, message.text,
       message.conceptId ?? null, message.imageUri ?? null, message.payloadJson ?? null,
       message.remoteKey ?? remoteKeyFromUri(message.imageUri),
       message.createdAt, message.updatedAt ?? message.createdAt]
    );
    await appendOutboxForRow(
      database, 'studio_chat_messages', message.id, existing ? 'update' : 'create'
    );
  });
}

export async function clearStudioChatThread(threadKey: string): Promise<void> {
  const database = await getDatabase();
  await database.withTransactionAsync(async () => {
    await softDeleteWhere(
      database, 'studio_chat_messages', 'threadKey = ?', [threadKey], nowIso()
    );
  });
}

/** Latest free-tinkering thread key, so drawer Studio resumes it. */
export async function getLatestFreeStudioThread(): Promise<string | null> {
  const database = await getDatabase();
  const row = await database.getFirstAsync<any>(
    `SELECT threadKey FROM studio_chat_messages
     WHERE threadKey LIKE 'free%' AND deletedAt IS NULL
     ORDER BY createdAt DESC, rowid DESC LIMIT 1`
  );
  return row?.threadKey ?? null;
}

export async function upsertStudioChatThread(thread: StudioChatThreadRecord): Promise<void> {
  const database = await getDatabase();
  await database.withTransactionAsync(async () => {
    const existing = await database.getFirstAsync<{ threadKey: string }>(
      'SELECT threadKey FROM studio_chat_threads WHERE threadKey = ?', [thread.threadKey]
    );
    await database.runAsync(
      `INSERT INTO studio_chat_threads (threadKey, title, saved, createdAt, updatedAt, deletedAt)
       VALUES (?, ?, ?, ?, ?, NULL)
       ON CONFLICT(threadKey) DO UPDATE SET title = excluded.title,
         saved = excluded.saved, updatedAt = excluded.updatedAt, deletedAt = NULL`,
      [thread.threadKey, thread.title, thread.saved ? 1 : 0, thread.createdAt, thread.updatedAt]
    );
    await appendOutboxForRow(
      database, 'studio_chat_threads', thread.threadKey, existing ? 'update' : 'create'
    );
  });
}

export async function getStudioChatThread(threadKey: string): Promise<StudioChatThreadRecord | null> {
  const database = await getDatabase();
  const row = await database.getFirstAsync<any>(
    'SELECT * FROM studio_chat_threads WHERE threadKey = ? AND deletedAt IS NULL', [threadKey]
  );
  return row ? { ...row, saved: row.saved === 1 || row.saved === true } : null;
}

/** Saved tinkering chats only; job chats are never mixed into this list. */
export async function listSavedStudioChats(): Promise<StudioChatThreadRecord[]> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<any>(
    `SELECT * FROM studio_chat_threads
     WHERE saved = 1 AND threadKey LIKE 'free%' AND deletedAt IS NULL
     ORDER BY updatedAt DESC`
  );
  return rows.map((row: any) => ({ ...row, saved: true }));
}

export async function deleteStudioChatThread(threadKey: string): Promise<void> {
  const database = await getDatabase();
  const deletedAt = nowIso();
  await database.withTransactionAsync(async () => {
    await softDeleteWhere(
      database, 'studio_chat_messages', 'threadKey = ?', [threadKey], deletedAt
    );
    await softDeleteWhere(
      database, 'studio_chat_threads', 'threadKey = ?', [threadKey], deletedAt
    );
  });
}
