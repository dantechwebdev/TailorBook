import { Customer, Job, Measurements, AppNotification, TailorSettings, JobReminder, ScratchNote, JobImage, StudioConcept, StudioChatMessageRecord, StudioChatThreadRecord } from '../types';
import {
  OutboxEntry,
  OutboxOperation,
  SyncTableName,
  appendToOutbox,
  isLiveRecord,
  liveOnly,
  makeOutboxEntry,
  remoteKeyForBase64,
  remoteKeyFromUri,
  splitSettings,
  touchesProfileSettings,
} from '../services/sync/syncLogic';
import {
  applyApproval,
  applyUnapprove,
  changedJobImages,
  sortJobImages,
} from '../services/studio/approvalLogic';

// Web mirror of database.ts: same records, same soft deletes, same outbox.
// One localStorage write per mutation is the web equivalent of the native
// transaction — data and its outbox entry land together or not at all.

const STORAGE_KEY = 'tailorbook_db';
const SYNC_SEEDED_KEY = 'syncOutboxSeeded';

interface DB {
  customers: Customer[];
  jobs: Job[];
  measurements: Measurements[];
  notifications: AppNotification[];
  settings: Record<string, string>;
  jobReminders: JobReminder[];
  scratchNotes: ScratchNote[];
  jobImages: JobImage[];
  studioConcepts: StudioConcept[];
  studioChatMessages: StudioChatMessageRecord[];
  studioChatThreads: StudioChatThreadRecord[];
  syncOutbox: OutboxEntry[];
}

function emptyDb(): DB {
  return {
    customers: [], jobs: [], measurements: [], notifications: [], settings: {},
    jobReminders: [], scratchNotes: [], jobImages: [], studioConcepts: [],
    studioChatMessages: [], studioChatThreads: [], syncOutbox: [],
  };
}

function load(): DB {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const db = { ...emptyDb(), ...JSON.parse(raw) } as DB;
      if (!db.settings?.[SYNC_SEEDED_KEY]) {
        seedOutbox(db);
        save(db);
      }
      return db;
    }
  } catch {}
  const db = emptyDb();
  db.settings[SYNC_SEEDED_KEY] = '1';
  return db;
}

function save(db: DB): void {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(db)); } catch {}
}

export async function getDatabase(): Promise<any> { return {}; }

// ─── Outbox ───────────────────────────────────────────────────────────────────

function queue(
  db: DB,
  tableName: SyncTableName,
  recordId: string,
  operation: OutboxOperation,
  payload: unknown
): void {
  db.syncOutbox = appendToOutbox(
    db.syncOutbox ?? [],
    makeOutboxEntry(tableName, recordId, operation, payload)
  );
}

/** Snapshot every existing record once, mirroring the native seed. */
function seedOutbox(db: DB): void {
  db.syncOutbox = [];
  const groups: [SyncTableName, Record<string, any>[], string][] = [
    ['customers', db.customers, 'id'],
    ['measurements', db.measurements, 'id'],
    ['jobs', db.jobs, 'id'],
    ['job_reminders', db.jobReminders, 'id'],
    ['scratch_notes', db.scratchNotes, 'id'],
    ['job_images', db.jobImages, 'id'],
    ['studio_concepts', db.studioConcepts, 'id'],
    ['studio_chat_messages', db.studioChatMessages, 'id'],
    ['studio_chat_threads', db.studioChatThreads, 'threadKey'],
  ];
  for (const [tableName, rows, pk] of groups) {
    for (const row of rows ?? []) {
      queue(db, tableName, String(row[pk]), row.deletedAt ? 'delete' : 'create', row);
    }
  }
  const { profile } = splitSettings(db.settings ?? {});
  if (Object.keys(profile).length > 0) {
    queue(db, 'settings', 'profile', 'update', { id: 'profile', ...profile });
  }
  db.settings = { ...(db.settings ?? {}), [SYNC_SEEDED_KEY]: '1' };
}

export async function getOutboxEntries(limit = 200): Promise<OutboxEntry[]> {
  const safeLimit = Math.max(1, Math.min(1000, Math.floor(limit) || 200));
  return [...(load().syncOutbox ?? [])]
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .slice(0, safeLimit);
}

export async function countOutboxEntries(): Promise<number> {
  return (load().syncOutbox ?? []).length;
}

export async function removeOutboxEntries(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const db = load();
  const drop = new Set(ids);
  db.syncOutbox = (db.syncOutbox ?? []).filter((e) => !drop.has(e.id));
  save(db);
}

export async function markOutboxAttempts(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const db = load();
  const bump = new Set(ids);
  db.syncOutbox = (db.syncOutbox ?? []).map((e) =>
    bump.has(e.id) ? { ...e, attempts: e.attempts + 1 } : e
  );
  save(db);
}

function nowIso(): string {
  return new Date().toISOString();
}

/** Tombstone matching live records in a list, queueing a delete per record. */
function softDelete<T extends { deletedAt?: string | null; updatedAt?: string }>(
  db: DB,
  tableName: SyncTableName,
  rows: T[],
  recordIdOf: (row: T) => string,
  matches: (row: T) => boolean,
  deletedAt: string
): T[] {
  return rows.map((row) => {
    if (!matches(row) || row.deletedAt) return row;
    const recordId = recordIdOf(row);
    queue(db, tableName, recordId, 'delete', { id: recordId, deletedAt, updatedAt: deletedAt });
    return { ...row, deletedAt, updatedAt: deletedAt };
  });
}

// ─── Settings ─────────────────────────────────────────────────────────────────

const DEFAULT_SETTINGS: TailorSettings = {
  tailorName: '', shopName: '', phone: '', location: '', currency: '₦',
  workDays: '["Mon","Tue","Wed","Thu","Fri","Sat"]',
  defaultApparel: '',
  onboardingComplete: '0',
  profilePhotoUri: '',
};

export async function getSettings(): Promise<TailorSettings> {
  const db = load();
  const s = db.settings || {};
  return { ...DEFAULT_SETTINGS, ...s } as TailorSettings;
}

export async function saveSettings(settings: Partial<TailorSettings>): Promise<void> {
  const db = load();
  const clean: Record<string, string> = {};
  for (const [key, value] of Object.entries(settings)) {
    if (value !== undefined) clean[key] = String(value);
  }
  db.settings = { ...db.settings, ...clean };
  if (touchesProfileSettings(clean)) {
    const { profile } = splitSettings(db.settings);
    queue(db, 'settings', 'profile', 'update', { id: 'profile', ...profile });
  }
  save(db);
}

// ─── Customers ────────────────────────────────────────────────────────────────

export async function getAllCustomers(): Promise<Customer[]> {
  return liveOnly(load().customers).sort((a, b) => a.name.localeCompare(b.name));
}

export async function getCustomerById(id: string): Promise<Customer | null> {
  return liveOnly(load().customers).find((c) => c.id === id) || null;
}

export async function createCustomer(customer: Customer): Promise<void> {
  const db = load();
  const record = { ...customer, remoteKey: customer.remoteKey ?? remoteKeyFromUri(customer.avatar) ?? undefined };
  db.customers.push(record);
  queue(db, 'customers', record.id, 'create', record);
  save(db);
}

export async function updateCustomer(customer: Customer): Promise<void> {
  const db = load();
  const record = { ...customer, remoteKey: customer.remoteKey ?? remoteKeyFromUri(customer.avatar) ?? undefined };
  db.customers = db.customers.map((c) => (c.id === record.id && isLiveRecord(c) ? record : c));
  queue(db, 'customers', record.id, 'update', record);
  save(db);
}

export async function deleteCustomer(id: string): Promise<void> {
  const db = load();
  const deletedAt = nowIso();
  const jobIds = new Set(
    liveOnly(db.jobs).filter((j) => j.customerId === id).map((j) => j.id)
  );
  db.jobReminders = softDelete(db, 'job_reminders', db.jobReminders, (r) => r.id, (r) => jobIds.has(r.jobId), deletedAt);
  db.jobImages = softDelete(db, 'job_images', db.jobImages, (i) => i.id, (i) => jobIds.has(i.jobId), deletedAt);
  db.jobs = softDelete(db, 'jobs', db.jobs, (j) => j.id, (j) => j.customerId === id, deletedAt);
  db.measurements = softDelete(db, 'measurements', db.measurements, (m) => m.id, (m) => m.customerId === id, deletedAt);
  db.customers = softDelete(db, 'customers', db.customers, (c) => c.id, (c) => c.id === id, deletedAt);
  save(db);
}

export async function searchCustomers(query: string): Promise<Customer[]> {
  const q = query.toLowerCase();
  return liveOnly(load().customers).filter(
    (c) => c.name.toLowerCase().includes(q) || c.phone.includes(q)
  );
}

// ─── Jobs ─────────────────────────────────────────────────────────────────────

function withPhotoKeys(job: Job): Job {
  const uris = job.photoUris ?? [];
  if (!uris.length) return job;
  return {
    ...job,
    photoRemoteKeys: uris.map((uri, i) => job.photoRemoteKeys?.[i] ?? remoteKeyFromUri(uri)),
  };
}

export async function getAllJobs(): Promise<Job[]> {
  return liveOnly(load().jobs).sort((a, b) => a.deliveryDate.localeCompare(b.deliveryDate));
}

export async function getJobsByCustomer(customerId: string): Promise<Job[]> {
  return liveOnly(load().jobs).filter((j) => j.customerId === customerId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function getJobById(id: string): Promise<Job | null> {
  return liveOnly(load().jobs).find((j) => j.id === id) || null;
}

export async function createJob(job: Job): Promise<void> {
  const db = load();
  const record = withPhotoKeys(job);
  db.jobs.push(record);
  queue(db, 'jobs', record.id, 'create', record);
  save(db);
}

export async function updateJob(job: Job): Promise<void> {
  const db = load();
  const record = withPhotoKeys(job);
  db.jobs = db.jobs.map((j) => (j.id === record.id && isLiveRecord(j) ? record : j));
  queue(db, 'jobs', record.id, 'update', record);
  save(db);
}

export async function updateJobStatus(id: string, status: string, updatedAt: string): Promise<void> {
  const db = load();
  db.jobs = db.jobs.map((j) => (j.id === id && isLiveRecord(j) ? { ...j, status: status as any, updatedAt } : j));
  const record = db.jobs.find((j) => j.id === id);
  if (record) queue(db, 'jobs', id, 'update', record);
  save(db);
}

export async function deleteJob(id: string): Promise<void> {
  const db = load();
  const deletedAt = nowIso();
  db.jobReminders = softDelete(db, 'job_reminders', db.jobReminders, (r) => r.id, (r) => r.jobId === id, deletedAt);
  db.jobImages = softDelete(db, 'job_images', db.jobImages, (i) => i.id, (i) => i.jobId === id, deletedAt);
  db.jobs = softDelete(db, 'jobs', db.jobs, (j) => j.id, (j) => j.id === id, deletedAt);
  save(db);
}

function todayStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export async function getJobsDueToday(): Promise<Job[]> {
  const today = todayStr();
  return liveOnly(load().jobs).filter(
    (j) => j.deliveryDate.split('T')[0] === today && j.status !== 'Delivered'
  );
}

export async function getOverdueJobs(): Promise<Job[]> {
  const today = todayStr();
  return liveOnly(load().jobs).filter(
    (j) => j.deliveryDate.split('T')[0] < today && j.status !== 'Delivered' && j.status !== 'Ready'
  );
}

export async function getPendingJobs(): Promise<Job[]> {
  const today = todayStr();
  return liveOnly(load().jobs).filter(
    (j) => j.status !== 'Delivered' && j.deliveryDate.split('T')[0] >= today
  );
}

export async function getReadyJobs(): Promise<Job[]> {
  return liveOnly(load().jobs).filter((j) => j.status === 'Ready');
}

export async function getRecentJobs(limit = 10): Promise<Job[]> {
  return liveOnly(load().jobs).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, limit);
}

export async function getPendingWaybills(): Promise<Job[]> {
  return liveOnly(load().jobs).filter((j) => j.deliveryType === 'waybill' && j.status === 'Ready')
    .sort((a, b) => a.deliveryDate.localeCompare(b.deliveryDate));
}

export async function getOutstandingBalances(): Promise<Job[]> {
  return liveOnly(load().jobs).filter((j) => j.status === 'Delivered' && j.balance > 0)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function searchJobs(query: string): Promise<Job[]> {
  const q = query.toLowerCase();
  return liveOnly(load().jobs).filter(
    (j) =>
      j.customerName.toLowerCase().includes(q) ||
      j.outfitType.toLowerCase().includes(q) ||
      j.status.toLowerCase().includes(q)
  );
}

// ─── Measurements ─────────────────────────────────────────────────────────────

export async function getMeasurementsByCustomer(customerId: string): Promise<Measurements[]> {
  return liveOnly(load().measurements).filter((m) => m.customerId === customerId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function getMeasurementById(id: string): Promise<Measurements | null> {
  return liveOnly(load().measurements).find((m) => m.id === id) || null;
}

export async function createMeasurement(measurement: Measurements): Promise<void> {
  const db = load();
  db.measurements.push(measurement);
  queue(db, 'measurements', measurement.id, 'create', measurement);
  save(db);
}

export async function updateMeasurement(measurement: Measurements): Promise<void> {
  const db = load();
  db.measurements = db.measurements.map((m) => (m.id === measurement.id && isLiveRecord(m) ? measurement : m));
  queue(db, 'measurements', measurement.id, 'update', measurement);
  save(db);
}

export async function deleteMeasurement(id: string): Promise<void> {
  const db = load();
  db.measurements = softDelete(db, 'measurements', db.measurements, (m) => m.id, (m) => m.id === id, nowIso());
  save(db);
}

// ─── Notifications (device-local, never queued) ──────────────────────────────

export async function getAllNotifications(): Promise<AppNotification[]> {
  return load().notifications.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 100);
}

export async function getUnreadNotificationCount(): Promise<number> {
  return load().notifications.filter((n) => !n.read).length;
}

export async function createNotification(notification: AppNotification): Promise<void> {
  const db = load(); db.notifications.unshift(notification); save(db);
}

export async function markNotificationRead(id: string): Promise<void> {
  const db = load();
  db.notifications = db.notifications.map((n) => (n.id === id ? { ...n, read: true } : n));
  save(db);
}

export async function markAllNotificationsRead(): Promise<void> {
  const db = load();
  db.notifications = db.notifications.map((n) => ({ ...n, read: true }));
  save(db);
}

export async function deleteNotificationsByJobId(jobId: string): Promise<void> {
  const db = load();
  db.notifications = db.notifications.filter((n) => n.jobId !== jobId || n.type === 'system');
  save(db);
}

// ─── Job Reminders ────────────────────────────────────────────────────────────

export async function getAllJobReminders(): Promise<JobReminder[]> {
  return liveOnly(load().jobReminders).sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
}

export async function getJobRemindersByJob(jobId: string): Promise<JobReminder[]> {
  return liveOnly(load().jobReminders).filter((r) => r.jobId === jobId)
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
}

export async function addJobReminderRecord(reminder: JobReminder): Promise<void> {
  const db = load();
  const record = { ...reminder, updatedAt: reminder.updatedAt ?? reminder.createdAt };
  db.jobReminders.push(record);
  queue(db, 'job_reminders', record.id, 'create', record);
  save(db);
}

export async function deleteJobReminderRecord(id: string): Promise<void> {
  const db = load();
  db.jobReminders = softDelete(db, 'job_reminders', db.jobReminders, (r) => r.id, (r) => r.id === id, nowIso());
  save(db);
}

export async function deleteAllJobRemindersForJob(jobId: string): Promise<void> {
  const db = load();
  db.jobReminders = softDelete(db, 'job_reminders', db.jobReminders, (r) => r.id, (r) => r.jobId === jobId, nowIso());
  save(db);
}

// ─── Scratch Notes ─────────────────────────────────────────────────────────────

export async function getAllScratchNotes(): Promise<ScratchNote[]> {
  return liveOnly(load().scratchNotes || []).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function createScratchNote(note: ScratchNote): Promise<void> {
  const db = load();
  db.scratchNotes = [note, ...(db.scratchNotes || [])];
  queue(db, 'scratch_notes', note.id, 'create', note);
  save(db);
}

export async function updateScratchNote(note: ScratchNote): Promise<void> {
  const db = load();
  db.scratchNotes = (db.scratchNotes || []).map((n) => (n.id === note.id && isLiveRecord(n) ? note : n));
  queue(db, 'scratch_notes', note.id, 'update', note);
  save(db);
}

export async function deleteScratchNote(id: string): Promise<void> {
  const db = load();
  db.scratchNotes = softDelete(db, 'scratch_notes', db.scratchNotes || [], (n) => n.id, (n) => n.id === id, nowIso());
  save(db);
}

// ─── Job Image Gallery Operations ─────────────────────────────────────────────

export async function getJobImages(jobId: string): Promise<JobImage[]> {
  const db = load();
  return sortJobImages(
    liveOnly(db.jobImages || []).filter((i) => i.jobId === jobId)
  );
}

function writeJobImageApproval(
  jobId: string,
  next: (images: JobImage[], now: string) => JobImage[]
): JobImage[] {
  const db = load();
  const before = liveOnly(db.jobImages || []).filter((i) => i.jobId === jobId);
  const after = next(before, nowIso());
  const afterById = new Map(after.map((img) => [img.id, img]));
  db.jobImages = (db.jobImages || []).map((img) => afterById.get(img.id) ?? img);
  for (const img of changedJobImages(before, after)) {
    queue(db, 'job_images', img.id, 'update', img);
  }
  save(db);
  return after;
}

/** Lock `imageId` as the job's one approved design (replaces previous). */
export async function setApprovedJobImage(jobId: string, imageId: string): Promise<JobImage[]> {
  return writeJobImageApproval(jobId, (images, now) => applyApproval(images, imageId, now));
}

/** Remove approval; the picture stays on the job as a plain concept. */
export async function clearApprovedJobImage(jobId: string, imageId: string): Promise<JobImage[]> {
  return writeJobImageApproval(jobId, (images, now) => applyUnapprove(images, imageId, now));
}

export async function addJobImage(image: JobImage): Promise<void> {
  const db = load();
  let remoteKey = image.remoteKey ?? remoteKeyFromUri(image.uri) ?? undefined;
  if (!remoteKey && image.uri.startsWith('data:')) {
    const ext = image.uri.includes('image/png') ? 'png' : 'jpg';
    remoteKey = remoteKeyForBase64(image.uri, ext);
  }
  const record = { ...image, remoteKey, updatedAt: image.updatedAt ?? image.createdAt };
  db.jobImages = [record, ...(db.jobImages || [])];
  queue(db, 'job_images', record.id, 'create', record);
  save(db);
}

export async function deleteJobImage(id: string): Promise<void> {
  const db = load();
  db.jobImages = softDelete(db, 'job_images', db.jobImages || [], (i) => i.id, (i) => i.id === id, nowIso());
  save(db);
}

// ─── Studio Concept Operations ────────────────────────────────────────────────

export async function getStudioConceptsByJob(jobId: string): Promise<StudioConcept[]> {
  const db = load();
  return liveOnly(db.studioConcepts || [])
    .map(normalizeConcept)
    .filter((c) => c.jobId === jobId)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

export async function getStudioConceptsByCustomer(customerId: string): Promise<StudioConcept[]> {
  const db = load();
  return liveOnly(db.studioConcepts || [])
    .map(normalizeConcept)
    .filter((c) => c.customerId === customerId)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

export async function getStudioConceptById(id: string): Promise<StudioConcept | null> {
  const db = load();
  const found = liveOnly(db.studioConcepts || []).find((c) => c.id === id);
  return found ? normalizeConcept(found) : null;
}

export async function getAllStudioConcepts(limit = 100): Promise<StudioConcept[]> {
  const db = load();
  const safeLimit = Math.max(1, Math.min(500, Math.floor(limit) || 100));
  return liveOnly(db.studioConcepts || [])
    .map(normalizeConcept)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
    .slice(0, safeLimit);
}

function withImageRemoteKeys(concept: StudioConcept): StudioConcept {
  return {
    ...concept,
    images: (concept.images ?? []).map((image) => ({
      ...image,
      remoteKey:
        image.remoteKey ??
        remoteKeyFromUri(image.uri) ??
        (image.uri?.startsWith('data:') ? remoteKeyForBase64(image.uri, 'jpg') : undefined),
    })),
    updatedAt: concept.updatedAt ?? concept.createdAt,
  };
}

export async function createStudioConcept(concept: StudioConcept): Promise<void> {
  const db = load();
  const record = normalizeConcept(withImageRemoteKeys(concept));
  db.studioConcepts = [record, ...(db.studioConcepts || [])];
  queue(db, 'studio_concepts', record.id, 'create', record);
  save(db);
}

export async function updateStudioConcept(
  id: string,
  patch: Partial<Omit<StudioConcept, 'id' | 'createdAt'>>
): Promise<boolean> {
  const db = load();
  let found = false;
  db.studioConcepts = (db.studioConcepts || []).map((c) => {
    if (c.id !== id || !isLiveRecord(c)) return c;
    found = true;
    return normalizeConcept(
      withImageRemoteKeys({ ...c, ...patch, id: c.id, createdAt: c.createdAt, updatedAt: nowIso() })
    );
  });
  if (found) {
    const record = db.studioConcepts.find((c) => c.id === id);
    if (record) queue(db, 'studio_concepts', id, 'update', record);
    save(db);
  }
  return found;
}

export async function deleteStudioConcept(id: string): Promise<boolean> {
  const db = load();
  const live = liveOnly(db.studioConcepts || []).some((c) => c.id === id);
  if (!live) return false;
  db.studioConcepts = softDelete(db, 'studio_concepts', db.studioConcepts || [], (c) => c.id, (c) => c.id === id, nowIso());
  save(db);
  return true;
}

/** Concepts stored before the pilot fields existed read back with defaults. */
function normalizeConcept(concept: StudioConcept): StudioConcept {
  const statuses = ['draft', 'sent', 'approved', 'changes_requested'];
  return {
    ...concept,
    images: Array.isArray(concept.images) ? concept.images : [],
    status: concept.status && statuses.includes(concept.status) ? concept.status : 'draft',
    favourite: concept.favourite === true,
    updatedAt: concept.updatedAt ?? concept.createdAt,
  };
}

// ─── Studio Chat Thread Operations (web mirror) ───────────────────────────────

export async function getStudioChatMessages(threadKey: string): Promise<StudioChatMessageRecord[]> {
  const db = load();
  return liveOnly(db.studioChatMessages || [])
    .filter((m) => m.threadKey === threadKey)
    .sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
}

export async function addStudioChatMessage(message: StudioChatMessageRecord): Promise<void> {
  const db = load();
  const existed = (db.studioChatMessages || []).some((m) => m.id === message.id);
  const record = {
    ...message,
    remoteKey: message.remoteKey ?? remoteKeyFromUri(message.imageUri) ?? undefined,
    updatedAt: message.updatedAt ?? message.createdAt,
    deletedAt: null,
  };
  db.studioChatMessages = [
    ...(db.studioChatMessages || []).filter((m) => m.id !== message.id),
    record,
  ];
  queue(db, 'studio_chat_messages', record.id, existed ? 'update' : 'create', record);
  save(db);
}

export async function clearStudioChatThread(threadKey: string): Promise<void> {
  const db = load();
  db.studioChatMessages = softDelete(
    db, 'studio_chat_messages', db.studioChatMessages || [],
    (m) => m.id, (m) => m.threadKey === threadKey, nowIso()
  );
  save(db);
}

export async function getLatestFreeStudioThread(): Promise<string | null> {
  const db = load();
  const free = liveOnly(db.studioChatMessages || [])
    .filter((m) => m.threadKey.startsWith('free'))
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  return free[0]?.threadKey ?? null;
}

export async function upsertStudioChatThread(thread: StudioChatThreadRecord): Promise<void> {
  const db = load();
  const existed = (db.studioChatThreads || []).some((t) => t.threadKey === thread.threadKey);
  const record = { ...thread, deletedAt: null };
  db.studioChatThreads = [
    ...(db.studioChatThreads || []).filter((t) => t.threadKey !== thread.threadKey),
    record,
  ];
  queue(db, 'studio_chat_threads', record.threadKey, existed ? 'update' : 'create', record);
  save(db);
}

export async function getStudioChatThread(threadKey: string): Promise<StudioChatThreadRecord | null> {
  const db = load();
  return liveOnly(db.studioChatThreads || []).find((t) => t.threadKey === threadKey) ?? null;
}

export async function listSavedStudioChats(): Promise<StudioChatThreadRecord[]> {
  const db = load();
  return liveOnly(db.studioChatThreads || [])
    .filter((t) => t.saved && t.threadKey.startsWith('free'))
    .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
}

export async function deleteStudioChatThread(threadKey: string): Promise<void> {
  const db = load();
  const deletedAt = nowIso();
  db.studioChatMessages = softDelete(
    db, 'studio_chat_messages', db.studioChatMessages || [],
    (m) => m.id, (m) => m.threadKey === threadKey, deletedAt
  );
  db.studioChatThreads = softDelete(
    db, 'studio_chat_threads', db.studioChatThreads || [],
    (t) => t.threadKey, (t) => t.threadKey === threadKey, deletedAt
  );
  save(db);
}
