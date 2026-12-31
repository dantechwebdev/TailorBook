import * as SQLite from 'expo-sqlite';
import { Customer, Job, Measurements, AppNotification, TailorSettings, JobReminder, ScratchNote, JobImage, StudioConcept, StudioChatMessageRecord, StudioChatThreadRecord } from '../types';

// ─── Database Singleton ────────────────────────────────────────────────────────

let db: SQLite.SQLiteDatabase | null = null;

export async function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (!db) {
    db = await SQLite.openDatabaseAsync('tailorbook.db');
    await initializeDatabase(db);
  }
  return db;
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
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS measurements (
      id TEXT PRIMARY KEY,
      customerId TEXT NOT NULL,
      template TEXT NOT NULL,
      data TEXT NOT NULL,
      label TEXT,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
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
      notes TEXT,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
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
      updatedAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS job_images (
      id TEXT PRIMARY KEY,
      jobId TEXT NOT NULL,
      category TEXT NOT NULL,
      uri TEXT NOT NULL,
      caption TEXT,
      sourceConceptId TEXT,
      createdAt TEXT NOT NULL,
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
      selectedImageId TEXT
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
      createdAt TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_studio_chat_thread ON studio_chat_messages(threadKey, createdAt);

    CREATE TABLE IF NOT EXISTS studio_chat_threads (
      threadKey TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      saved INTEGER NOT NULL DEFAULT 0,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL
    );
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
  ];
  for (const sql of migrations) {
    try { await database.execAsync(sql); } catch (_) {}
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
  const { samplePhotoUri: _ignored, ...rest } = row;
  return { ...rest, photoUris };
}

// ─── Settings Operations ──────────────────────────────────────────────────────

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

export async function saveSettings(settings: TailorSettings): Promise<void> {
  const database = await getDatabase();
  for (const [key, value] of Object.entries(settings)) {
    if (value === undefined) continue; // never persist the string "undefined"
    await database.runAsync(
      'INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)',
      [key, String(value)]
    );
  }
}

// ─── Customer Operations ──────────────────────────────────────────────────────

export async function getAllCustomers(): Promise<Customer[]> {
  const database = await getDatabase();
  return database.getAllAsync<Customer>('SELECT * FROM customers ORDER BY name ASC');
}

export async function getCustomerById(id: string): Promise<Customer | null> {
  const database = await getDatabase();
  const result = await database.getFirstAsync<Customer>(
    'SELECT * FROM customers WHERE id = ?', [id]
  );
  return result || null;
}

export async function createCustomer(customer: Customer): Promise<void> {
  const database = await getDatabase();
  await database.runAsync(
    `INSERT INTO customers (id, name, phone, whatsappPhone, notes, avatar, createdAt, updatedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      customer.id, customer.name, customer.phone,
      customer.whatsappPhone || null, customer.notes || null,
      customer.avatar || null, customer.createdAt, customer.updatedAt,
    ]
  );
}

export async function updateCustomer(customer: Customer): Promise<void> {
  const database = await getDatabase();
  await database.runAsync(
    `UPDATE customers SET name=?, phone=?, whatsappPhone=?, notes=?, avatar=?, updatedAt=?
     WHERE id=?`,
    [
      customer.name, customer.phone, customer.whatsappPhone || null,
      customer.notes || null, customer.avatar || null,
      customer.updatedAt, customer.id,
    ]
  );
}

export async function deleteCustomer(id: string): Promise<void> {
  const database = await getDatabase();
  await database.runAsync('DELETE FROM customers WHERE id = ?', [id]);
}

export async function searchCustomers(query: string): Promise<Customer[]> {
  const database = await getDatabase();
  const pattern = `%${query}%`;
  return database.getAllAsync<Customer>(
    'SELECT * FROM customers WHERE name LIKE ? OR phone LIKE ? ORDER BY name ASC',
    [pattern, pattern]
  );
}

// ─── Job Operations ───────────────────────────────────────────────────────────

export async function getAllJobs(): Promise<Job[]> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<any>('SELECT * FROM jobs ORDER BY deliveryDate ASC');
  return rows.map(parseJobRow);
}

export async function getJobsByCustomer(customerId: string): Promise<Job[]> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<any>(
    'SELECT * FROM jobs WHERE customerId = ? ORDER BY createdAt DESC', [customerId]
  );
  return rows.map(parseJobRow);
}

export async function getJobById(id: string): Promise<Job | null> {
  const database = await getDatabase();
  const row = await database.getFirstAsync<any>('SELECT * FROM jobs WHERE id = ?', [id]);
  return row ? parseJobRow(row) : null;
}

export async function createJob(job: Job): Promise<void> {
  const database = await getDatabase();
  await database.runAsync(
    `INSERT INTO jobs (id, customerId, customerName, customerPhone, outfitType, style, fabric,
      deliveryDate, deliveryType, deliveryAddress, price, deposit, balance, status,
      measurementId, photoUris, notes, createdAt, updatedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      job.id, job.customerId, job.customerName, job.customerPhone || null,
      job.outfitType, job.style || null, job.fabric || null,
      job.deliveryDate, job.deliveryType || 'pickup', job.deliveryAddress || null,
      job.price, job.deposit, job.balance, job.status,
      job.measurementId || null,
      job.photoUris?.length ? JSON.stringify(job.photoUris) : null,
      job.notes || null, job.createdAt, job.updatedAt,
    ]
  );
}

export async function updateJob(job: Job): Promise<void> {
  const database = await getDatabase();
  await database.runAsync(
    `UPDATE jobs SET customerId=?, customerName=?, customerPhone=?, outfitType=?, style=?,
      fabric=?, deliveryDate=?, deliveryType=?, deliveryAddress=?, price=?, deposit=?,
      balance=?, status=?, measurementId=?, photoUris=?, notes=?, updatedAt=?
     WHERE id=?`,
    [
      job.customerId, job.customerName, job.customerPhone || null,
      job.outfitType, job.style || null, job.fabric || null,
      job.deliveryDate, job.deliveryType || 'pickup', job.deliveryAddress || null,
      job.price, job.deposit, job.balance, job.status,
      job.measurementId || null,
      job.photoUris?.length ? JSON.stringify(job.photoUris) : null,
      job.notes || null, job.updatedAt, job.id,
    ]
  );
}

export async function updateJobStatus(id: string, status: string, updatedAt: string): Promise<void> {
  const database = await getDatabase();
  await database.runAsync(
    'UPDATE jobs SET status = ?, updatedAt = ? WHERE id = ?', [status, updatedAt, id]
  );
}

export async function deleteJob(id: string): Promise<void> {
  const database = await getDatabase();
  await database.runAsync('DELETE FROM jobs WHERE id = ?', [id]);
}

export async function getJobsDueToday(): Promise<Job[]> {
  const database = await getDatabase();
  const today = getTodayLocal();
  const rows = await database.getAllAsync<any>(
    `SELECT * FROM jobs WHERE DATE(deliveryDate) = ? AND status NOT IN ('Delivered')
     ORDER BY deliveryDate ASC`,
    [today]
  );
  return rows.map(parseJobRow);
}

export async function getOverdueJobs(): Promise<Job[]> {
  const database = await getDatabase();
  const today = getTodayLocal();
  const rows = await database.getAllAsync<any>(
    `SELECT * FROM jobs WHERE DATE(deliveryDate) < ? AND status NOT IN ('Delivered', 'Ready')
     ORDER BY deliveryDate ASC`,
    [today]
  );
  return rows.map(parseJobRow);
}

export async function getPendingJobs(): Promise<Job[]> {
  const database = await getDatabase();
  const today = getTodayLocal();
  const rows = await database.getAllAsync<any>(
    `SELECT * FROM jobs WHERE status NOT IN ('Delivered') AND DATE(deliveryDate) >= ?
     ORDER BY deliveryDate ASC`,
    [today]
  );
  return rows.map(parseJobRow);
}

export async function getReadyJobs(): Promise<Job[]> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<any>(
    `SELECT * FROM jobs WHERE status = 'Ready' ORDER BY deliveryDate ASC`
  );
  return rows.map(parseJobRow);
}

export async function getRecentJobs(limit = 10): Promise<Job[]> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<any>(
    'SELECT * FROM jobs ORDER BY updatedAt DESC LIMIT ?', [limit]
  );
  return rows.map(parseJobRow);
}

export async function getPendingWaybills(): Promise<Job[]> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<any>(
    `SELECT * FROM jobs WHERE deliveryType = 'waybill' AND status = 'Ready'
     ORDER BY deliveryDate ASC`
  );
  return rows.map(parseJobRow);
}

export async function getOutstandingBalances(): Promise<Job[]> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<any>(
    `SELECT * FROM jobs WHERE status = 'Delivered' AND balance > 0
     ORDER BY updatedAt DESC`
  );
  return rows.map(parseJobRow);
}

export async function searchJobs(query: string): Promise<Job[]> {
  const database = await getDatabase();
  const pattern = `%${query}%`;
  const rows = await database.getAllAsync<any>(
    `SELECT * FROM jobs WHERE customerName LIKE ? OR outfitType LIKE ? OR status LIKE ?
     ORDER BY deliveryDate ASC`,
    [pattern, pattern, pattern]
  );
  return rows.map(parseJobRow);
}

// ─── Measurements Operations ──────────────────────────────────────────────────

export async function getMeasurementsByCustomer(customerId: string): Promise<Measurements[]> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<any>(
    'SELECT * FROM measurements WHERE customerId = ? ORDER BY createdAt DESC', [customerId]
  );
  return rows.map((row) => ({
    ...row,
    data: (() => { try { return JSON.parse(row.data); } catch { return {}; } })(),
  }));
}

export async function getMeasurementById(id: string): Promise<Measurements | null> {
  const database = await getDatabase();
  const row = await database.getFirstAsync<any>(
    'SELECT * FROM measurements WHERE id = ?', [id]
  );
  if (!row) return null;
  return { ...row, data: (() => { try { return JSON.parse(row.data); } catch { return {}; } })() };
}

export async function createMeasurement(measurement: Measurements): Promise<void> {
  const database = await getDatabase();
  await database.runAsync(
    `INSERT INTO measurements (id, customerId, template, data, label, createdAt, updatedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      measurement.id, measurement.customerId, measurement.template,
      JSON.stringify(measurement.data), measurement.label || null,
      measurement.createdAt, measurement.updatedAt,
    ]
  );
}

export async function updateMeasurement(measurement: Measurements): Promise<void> {
  const database = await getDatabase();
  await database.runAsync(
    `UPDATE measurements SET template=?, data=?, label=?, updatedAt=? WHERE id=?`,
    [
      measurement.template, JSON.stringify(measurement.data),
      measurement.label || null, measurement.updatedAt, measurement.id,
    ]
  );
}

// ─── Notification Operations ──────────────────────────────────────────────────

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

export async function getAllJobReminders(): Promise<JobReminder[]> {
  const database = await getDatabase();
  return database.getAllAsync<JobReminder>('SELECT * FROM job_reminders ORDER BY scheduledAt ASC');
}

export async function getJobRemindersByJob(jobId: string): Promise<JobReminder[]> {
  const database = await getDatabase();
  return database.getAllAsync<JobReminder>(
    'SELECT * FROM job_reminders WHERE jobId = ? ORDER BY scheduledAt ASC', [jobId]
  );
}

export async function addJobReminderRecord(reminder: JobReminder): Promise<void> {
  const database = await getDatabase();
  await database.runAsync(
    `INSERT INTO job_reminders (id, jobId, scheduledAt, label, daysBefore, repeatEvery, notifIdentifier, createdAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      reminder.id, reminder.jobId, reminder.scheduledAt,
      reminder.label || '', reminder.daysBefore ?? null,
      reminder.repeatEvery ?? 0, reminder.notifIdentifier || null,
      reminder.createdAt,
    ]
  );
}

export async function deleteJobReminderRecord(id: string): Promise<void> {
  const database = await getDatabase();
  await database.runAsync('DELETE FROM job_reminders WHERE id = ?', [id]);
}

export async function deleteAllJobRemindersForJob(jobId: string): Promise<void> {
  const database = await getDatabase();
  await database.runAsync('DELETE FROM job_reminders WHERE jobId = ?', [jobId]);
}

// ─── Scratch Note Operations ──────────────────────────────────────────────────

export async function getAllScratchNotes(): Promise<ScratchNote[]> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<any>('SELECT * FROM scratch_notes ORDER BY updatedAt DESC');
  return rows.map((r) => ({ ...r, isDone: r.isDone === 1 }));
}

export async function createScratchNote(note: ScratchNote): Promise<void> {
  const database = await getDatabase();
  await database.runAsync(
    `INSERT INTO scratch_notes (id, text, title, content, noteType, payload, reminderAt, notifIdentifier, isDone, createdAt, updatedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [note.id, note.text, note.title ?? null, note.content ?? null, note.noteType ?? null, note.payload ?? null, note.reminderAt ?? null, note.notifIdentifier ?? null,
     note.isDone ? 1 : 0, note.createdAt, note.updatedAt]
  );
}

export async function updateScratchNote(note: ScratchNote): Promise<void> {
  const database = await getDatabase();
  await database.runAsync(
    `UPDATE scratch_notes SET text=?, title=?, content=?, noteType=?, payload=?, reminderAt=?, notifIdentifier=?, isDone=?, updatedAt=? WHERE id=?`,
    [note.text, note.title ?? null, note.content ?? null, note.noteType ?? null, note.payload ?? null, note.reminderAt ?? null, note.notifIdentifier ?? null,
     note.isDone ? 1 : 0, note.updatedAt, note.id]
  );
}

export async function deleteScratchNote(id: string): Promise<void> {
  const database = await getDatabase();
  await database.runAsync('DELETE FROM scratch_notes WHERE id = ?', [id]);
}

// ─── Job Image Gallery Operations ─────────────────────────────────────────────
// Categorized images (customer photo, reference, AI concept, approved design,
// production photo, final delivery). Separate from the legacy `photoUris`
// column on jobs, which continues to work unmodified for existing data.

export async function getJobImages(jobId: string): Promise<JobImage[]> {
  const database = await getDatabase();
  return database.getAllAsync<JobImage>(
    'SELECT * FROM job_images WHERE jobId = ? ORDER BY createdAt DESC',
    [jobId]
  );
}

export async function addJobImage(image: JobImage): Promise<void> {
  const database = await getDatabase();
  await database.runAsync(
    `INSERT INTO job_images (id, jobId, category, uri, caption, sourceConceptId, createdAt)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [image.id, image.jobId, image.category, image.uri, image.caption ?? null, image.sourceConceptId ?? null, image.createdAt]
  );
}

export async function deleteJobImage(id: string): Promise<void> {
  const database = await getDatabase();
  await database.runAsync('DELETE FROM job_images WHERE id = ?', [id]);
}

// ─── Studio Concept Operations ────────────────────────────────────────────────
// AI-generated design concepts from TailorStudio. `images` is stored as a JSON
// blob since a concept can hold multiple generated variations at once.

export async function getStudioConceptsByJob(jobId: string): Promise<StudioConcept[]> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<any>(
    'SELECT * FROM studio_concepts WHERE jobId = ? ORDER BY createdAt DESC',
    [jobId]
  );
  return rows.map(parseConceptRow);
}

export async function getStudioConceptsByCustomer(customerId: string): Promise<StudioConcept[]> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<any>(
    'SELECT * FROM studio_concepts WHERE customerId = ? ORDER BY createdAt DESC',
    [customerId]
  );
  return rows.map(parseConceptRow);
}

export async function getStudioConceptById(id: string): Promise<StudioConcept | null> {
  const database = await getDatabase();
  const row = await database.getFirstAsync<any>('SELECT * FROM studio_concepts WHERE id = ?', [id]);
  return row ? parseConceptRow(row) : null;
}

/** Every concept, newest first — for the Studio gallery / favourites view. */
export async function getAllStudioConcepts(limit = 100): Promise<StudioConcept[]> {
  const database = await getDatabase();
  const safeLimit = Math.max(1, Math.min(500, Math.floor(limit) || 100));
  const rows = await database.getAllAsync<any>(
    'SELECT * FROM studio_concepts ORDER BY createdAt DESC LIMIT ?',
    [safeLimit]
  );
  return rows.map(parseConceptRow);
}

export async function createStudioConcept(concept: StudioConcept): Promise<void> {
  const database = await getDatabase();
  await database.runAsync(
    `INSERT INTO studio_concepts
      (id, jobId, customerId, parentConceptId, prompt, images, outfitType, colorNotes,
       embroideryNotes, fabricNotes, styleMode, createdAt,
       status, favourite, colour, occasion, briefJson, selectedImageId)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      concept.id, concept.jobId ?? null, concept.customerId ?? null, concept.parentConceptId ?? null,
      concept.prompt, JSON.stringify(concept.images),
      concept.outfitType ?? null, concept.colorNotes ?? null, concept.embroideryNotes ?? null,
      concept.fabricNotes ?? null, concept.styleMode ?? null, concept.createdAt,
      concept.status ?? 'draft', concept.favourite ? 1 : 0,
      concept.colour ?? null, concept.occasion ?? null,
      concept.briefJson ?? null, concept.selectedImageId ?? null,
    ]
  );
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
    images: (c) => JSON.stringify(c.images ?? []),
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
  const values: Array<string | number | null> = [];
  for (const [field, toValue] of Object.entries(columns)) {
    if (field in patch) {
      sets.push(`${field} = ?`);
      values.push(toValue(patch as StudioConcept));
    }
  }
  if (sets.length === 0) return false;
  const database = await getDatabase();
  const result = await database.runAsync(
    `UPDATE studio_concepts SET ${sets.join(', ')} WHERE id = ?`,
    [...values, id]
  );
  return result.changes > 0;
}

/** Delete a concept row. Image files on disk are the caller's to clean up. */
export async function deleteStudioConcept(id: string): Promise<boolean> {
  const database = await getDatabase();
  const result = await database.runAsync('DELETE FROM studio_concepts WHERE id = ?', [id]);
  return result.changes > 0;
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
    'SELECT * FROM studio_chat_messages WHERE threadKey = ? ORDER BY createdAt ASC, rowid ASC',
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
    createdAt: row.createdAt,
  }));
}

export async function addStudioChatMessage(message: StudioChatMessageRecord): Promise<void> {
  const database = await getDatabase();
  await database.runAsync(
    `INSERT OR REPLACE INTO studio_chat_messages
      (id, threadKey, role, kind, text, conceptId, imageUri, payloadJson, createdAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [message.id, message.threadKey, message.role, message.kind, message.text,
     message.conceptId ?? null, message.imageUri ?? null, message.payloadJson ?? null, message.createdAt]
  );
}

export async function clearStudioChatThread(threadKey: string): Promise<void> {
  const database = await getDatabase();
  await database.runAsync('DELETE FROM studio_chat_messages WHERE threadKey = ?', [threadKey]);
}

/** Latest free-tinkering thread key, so drawer Studio resumes it. */
export async function getLatestFreeStudioThread(): Promise<string | null> {
  const database = await getDatabase();
  const row = await database.getFirstAsync<any>(
    `SELECT threadKey FROM studio_chat_messages
     WHERE threadKey LIKE 'free%' ORDER BY createdAt DESC, rowid DESC LIMIT 1`
  );
  return row?.threadKey ?? null;
}

export async function upsertStudioChatThread(thread: StudioChatThreadRecord): Promise<void> {
  const database = await getDatabase();
  await database.runAsync(
    `INSERT INTO studio_chat_threads (threadKey, title, saved, createdAt, updatedAt)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(threadKey) DO UPDATE SET title = excluded.title,
       saved = excluded.saved, updatedAt = excluded.updatedAt`,
    [thread.threadKey, thread.title, thread.saved ? 1 : 0, thread.createdAt, thread.updatedAt]
  );
}

export async function getStudioChatThread(threadKey: string): Promise<StudioChatThreadRecord | null> {
  const database = await getDatabase();
  const row = await database.getFirstAsync<any>(
    'SELECT * FROM studio_chat_threads WHERE threadKey = ?', [threadKey]
  );
  return row ? { ...row, saved: row.saved === 1 || row.saved === true } : null;
}

/** Saved tinkering chats only; job chats are never mixed into this list. */
export async function listSavedStudioChats(): Promise<StudioChatThreadRecord[]> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<any>(
    `SELECT * FROM studio_chat_threads
     WHERE saved = 1 AND threadKey LIKE 'free%' ORDER BY updatedAt DESC`
  );
  return rows.map((row: any) => ({ ...row, saved: true }));
}

export async function deleteStudioChatThread(threadKey: string): Promise<void> {
  const database = await getDatabase();
  await database.runAsync('DELETE FROM studio_chat_messages WHERE threadKey = ?', [threadKey]);
  await database.runAsync('DELETE FROM studio_chat_threads WHERE threadKey = ?', [threadKey]);
}
