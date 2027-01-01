// TailorBook local backup format — pure logic, no React Native imports.
// Unit-tested in test/backup.test.mjs (compiled with tsconfig.test.json).
//
// A backup is a single JSON file the tailor keeps wherever they like
// (WhatsApp to self, Drive, email). It contains every SQLite table as raw
// rows plus job/profile photos embedded as base64, so restoring on a new
// phone brings back the full record book. Validation is strict and runs
// BEFORE any live data is touched.

import { isJobStatus } from '../../utils/jobStatus';

export const BACKUP_FORMAT = 'tailorbook-backup';
// v2 adds sync groundwork columns (updatedAt / deletedAt tombstones /
// media remote keys). v1 backups still restore: missing columns read as
// null and updatedAt backfills from createdAt.
export const BACKUP_VERSION = 2;

export type BackupRow = Record<string, string | number | null>;

/** Tables in parent-first insert order (foreign keys point backwards). */
export const BACKUP_TABLES = [
  'customers',
  'measurements',
  'jobs',
  'notifications',
  'settings',
  'job_reminders',
  'scratch_notes',
  'job_images',
  'studio_concepts',
  'studio_chat_messages',
  'studio_chat_threads',
] as const;

export type BackupTable = (typeof BACKUP_TABLES)[number];

/** Column whitelist per table — must match src/utils/database.ts schema. */
export const TABLE_COLUMNS: Record<BackupTable, string[]> = {
  customers: ['id', 'name', 'phone', 'whatsappPhone', 'notes', 'avatar', 'remoteKey', 'createdAt', 'updatedAt', 'deletedAt'],
  measurements: ['id', 'customerId', 'template', 'data', 'label', 'createdAt', 'updatedAt', 'deletedAt'],
  jobs: [
    'id', 'customerId', 'customerName', 'customerPhone', 'outfitType', 'style', 'fabric',
    'deliveryDate', 'deliveryType', 'deliveryAddress', 'price', 'deposit', 'balance',
    'status', 'measurementId', 'samplePhotoUri', 'photoUris', 'photoRemoteKeys', 'notes',
    'createdAt', 'updatedAt', 'deletedAt',
  ],
  notifications: ['id', 'type', 'title', 'message', 'jobId', 'customerId', 'read', 'createdAt'],
  settings: ['key', 'value'],
  job_reminders: ['id', 'jobId', 'scheduledAt', 'label', 'daysBefore', 'repeatEvery', 'notifIdentifier', 'createdAt', 'updatedAt', 'deletedAt'],
  scratch_notes: ['id', 'text', 'title', 'content', 'noteType', 'payload', 'reminderAt', 'notifIdentifier', 'isDone', 'createdAt', 'updatedAt', 'deletedAt'],
  // Approved-design lock fields; older backups lack them and still
  // validate (restore inserts null, legacy category still resolves).
  job_images: ['id', 'jobId', 'category', 'uri', 'remoteKey', 'caption', 'sourceConceptId', 'isApproved', 'approvedAt', 'createdAt', 'updatedAt', 'deletedAt'],
  studio_concepts: [
    'id', 'jobId', 'customerId', 'parentConceptId', 'prompt', 'images', 'outfitType',
    'colorNotes', 'embroideryNotes', 'fabricNotes', 'styleMode', 'createdAt',
    // Tailor Studio pilot fields. Backups made before these existed simply
    // lack them and still validate (whitelist allows missing columns;
    // restore inserts null, which reads back as draft / not favourite).
    'status', 'favourite', 'colour', 'occasion', 'briefJson', 'selectedImageId',
    'updatedAt', 'deletedAt',
  ],
  // Studio chat threads. Backups made before chat existed lack this table
  // and still validate (missing table reads as empty).
  studio_chat_messages: [
    'id', 'threadKey', 'role', 'kind', 'text', 'conceptId', 'imageUri', 'payloadJson',
    'remoteKey', 'createdAt', 'updatedAt', 'deletedAt',
  ],
  studio_chat_threads: ['threadKey', 'title', 'saved', 'createdAt', 'updatedAt', 'deletedAt'],
};

/** Fields that must be present and non-empty for a row to be valid. */
const REQUIRED_FIELDS: Partial<Record<BackupTable, string[]>> = {
  customers: ['id', 'name', 'phone', 'createdAt', 'updatedAt'],
  measurements: ['id', 'customerId', 'template', 'data', 'createdAt', 'updatedAt'],
  jobs: ['id', 'customerId', 'customerName', 'outfitType', 'deliveryDate', 'createdAt', 'updatedAt'],
  notifications: ['id', 'type', 'title', 'message', 'createdAt'],
  settings: ['key', 'value'],
  job_reminders: ['id', 'jobId', 'scheduledAt', 'createdAt'],
  scratch_notes: ['id', 'text', 'createdAt', 'updatedAt'],
  job_images: ['id', 'jobId', 'category', 'uri', 'createdAt'],
  studio_concepts: ['id', 'prompt', 'images', 'createdAt'],
  studio_chat_messages: ['id', 'threadKey', 'role', 'kind', 'text', 'createdAt'],
  studio_chat_threads: ['threadKey', 'title', 'createdAt', 'updatedAt'],
};

export interface BackupPhoto {
  /** Original on-device URI the photo had when the backup was made. */
  uri: string;
  fileName: string;
  /** Base64 file contents. */
  base64: string;
}

export interface TailorBookBackup {
  format: typeof BACKUP_FORMAT;
  version: number;
  exportedAt: string;
  appVersion: string;
  tables: Record<BackupTable, BackupRow[]>;
  photos: BackupPhoto[];
  /** Photos referenced by records but missing on the exporting phone. */
  missingPhotos: string[];
}

export interface BackupSummary {
  exportedAt: string;
  customers: number;
  jobs: number;
  measurements: number;
  scratchNotes: number;
  photos: number;
  missingPhotos: number;
}

export class BackupValidationError extends Error {}

function fail(message: string): never {
  throw new BackupValidationError(message);
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function validateRow(table: BackupTable, row: unknown, index: number): BackupRow {
  if (!isPlainObject(row)) fail(`Backup is damaged: ${table} record ${index + 1} is not valid.`);
  const allowed = new Set(TABLE_COLUMNS[table]);
  const clean: BackupRow = {};
  for (const [key, value] of Object.entries(row)) {
    if (!allowed.has(key)) continue; // ignore unknown columns (forward-compat)
    if (value !== null && typeof value !== 'string' && typeof value !== 'number') {
      fail(`Backup is damaged: ${table} record ${index + 1} has an invalid "${key}" value.`);
    }
    if (typeof value === 'number' && !Number.isFinite(value)) {
      fail(`Backup is damaged: ${table} record ${index + 1} has an invalid "${key}" number.`);
    }
    clean[key] = value as string | number | null;
  }
  for (const field of REQUIRED_FIELDS[table] ?? []) {
    const v = clean[field];
    // Empty string is a legitimate settings value (e.g. no profile photo).
    if (v === undefined || v === null || (v === '' && !(table === 'settings' && field === 'value'))) {
      fail(`Backup is damaged: a ${table} record is missing its "${field}".`);
    }
  }
  return clean;
}

/**
 * Parse + strictly validate a backup file's text. Throws
 * BackupValidationError with a tailor-readable message on any problem.
 * Nothing here touches live data.
 */
export function parseAndValidateBackup(text: string): TailorBookBackup {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    fail('This file is not a TailorBook backup (it is not readable data). Pick the backup file you exported from TailorBook.');
  }
  if (!isPlainObject(raw)) fail('This file is not a TailorBook backup.');
  if (raw.format !== BACKUP_FORMAT) {
    fail('This file is not a TailorBook backup. Pick the file you exported from TailorBook (it ends in .json).');
  }
  if (typeof raw.version !== 'number' || raw.version < 1) {
    fail('This backup file is damaged (no version).');
  }
  if (raw.version > BACKUP_VERSION) {
    fail('This backup was made by a newer version of TailorBook. Update the app first, then restore.');
  }
  if (typeof raw.exportedAt !== 'string' || Number.isNaN(Date.parse(raw.exportedAt))) {
    fail('This backup file is damaged (no export date).');
  }
  if (!isPlainObject(raw.tables)) fail('This backup file is damaged (no records inside).');

  const tables = {} as Record<BackupTable, BackupRow[]>;
  for (const table of BACKUP_TABLES) {
    const rows = (raw.tables as Record<string, unknown>)[table];
    if (rows === undefined) {
      tables[table] = [];
      continue;
    }
    if (!Array.isArray(rows)) fail(`Backup is damaged: "${table}" records are not a list.`);
    tables[table] = rows.map((r, i) => validateRow(table, r, i));
  }

  // Older backups lack updatedAt on some tables — backfill from createdAt
  // so restored records carry the same shape as new ones.
  for (const table of BACKUP_TABLES) {
    if (!TABLE_COLUMNS[table].includes('updatedAt')) continue;
    for (const row of tables[table]) {
      if (!row.updatedAt && typeof row.createdAt === 'string') {
        row.updatedAt = row.createdAt;
      }
    }
  }

  // Duplicate primary keys would corrupt the restore — reject up front.
  for (const table of BACKUP_TABLES) {
    const keyField =
      table === 'settings' ? 'key' : table === 'studio_chat_threads' ? 'threadKey' : 'id';
    const seen = new Set<string>();
    for (const row of tables[table]) {
      const k = String(row[keyField]);
      if (seen.has(k)) fail(`Backup is damaged: duplicate ${table} record "${k}".`);
      seen.add(k);
    }
  }

  // Referential integrity: children must point at records in the backup.
  const customerIds = new Set(tables.customers.map((r) => String(r.id)));
  const jobIds = new Set(tables.jobs.map((r) => String(r.id)));
  for (const m of tables.measurements) {
    if (!customerIds.has(String(m.customerId))) {
      fail('Backup is damaged: a measurement belongs to a customer who is not in the backup.');
    }
  }
  for (const j of tables.jobs) {
    if (!customerIds.has(String(j.customerId))) {
      fail('Backup is damaged: a job belongs to a customer who is not in the backup.');
    }
    if (!isJobStatus(j.status)) {
      fail(`Backup is damaged: a job has an unknown status "${String(j.status)}".`);
    }
    for (const field of ['price', 'deposit', 'balance'] as const) {
      const v = j[field];
      if (v !== null && v !== undefined && (typeof v !== 'number' || v < 0)) {
        fail(`Backup is damaged: a job has an invalid ${field}.`);
      }
    }
    if (typeof j.photoUris === 'string' && j.photoUris) {
      try {
        const parsed = JSON.parse(j.photoUris);
        if (!Array.isArray(parsed) || parsed.some((p) => typeof p !== 'string')) throw new Error();
      } catch {
        fail('Backup is damaged: a job has invalid photo data.');
      }
    }
  }
  for (const r of tables.job_reminders) {
    if (!jobIds.has(String(r.jobId))) fail('Backup is damaged: a reminder belongs to a job not in the backup.');
  }
  for (const img of tables.job_images) {
    if (!jobIds.has(String(img.jobId))) fail('Backup is damaged: a job photo belongs to a job not in the backup.');
  }

  const photos: BackupPhoto[] = [];
  if (raw.photos !== undefined) {
    if (!Array.isArray(raw.photos)) fail('Backup is damaged: photo data is not a list.');
    for (const p of raw.photos) {
      if (
        !isPlainObject(p) ||
        typeof p.uri !== 'string' || !p.uri ||
        typeof p.fileName !== 'string' || !p.fileName ||
        typeof p.base64 !== 'string' || !p.base64 ||
        !/^[A-Za-z0-9+/=\s]+$/.test(p.base64)
      ) {
        fail('Backup is damaged: a photo inside it is not readable.');
      }
      photos.push({ uri: p.uri, fileName: p.fileName, base64: p.base64 });
    }
  }

  const missingPhotos = Array.isArray(raw.missingPhotos)
    ? raw.missingPhotos.filter((x): x is string => typeof x === 'string')
    : [];

  return {
    format: BACKUP_FORMAT,
    version: raw.version,
    exportedAt: raw.exportedAt,
    appVersion: typeof raw.appVersion === 'string' ? raw.appVersion : '',
    tables,
    photos,
    missingPhotos,
  };
}

export function summarizeBackup(backup: TailorBookBackup): BackupSummary {
  const live = (rows: BackupRow[]) => rows.filter((r) => !r.deletedAt).length;
  return {
    exportedAt: backup.exportedAt,
    customers: live(backup.tables.customers),
    jobs: live(backup.tables.jobs),
    measurements: live(backup.tables.measurements),
    scratchNotes: live(backup.tables.scratch_notes),
    photos: backup.photos.length,
    missingPhotos: backup.missingPhotos.length,
  };
}

/** Parse a studio_concepts.images JSON blob; [] when unreadable. */
function parseConceptImages(value: unknown): Array<Record<string, unknown> | null> {
  if (typeof value !== 'string' || !value) return [];
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((item) =>
      typeof item === 'object' && item !== null ? (item as Record<string, unknown>) : null
    );
  } catch {
    return [];
  }
}

/** Every on-device photo URI referenced by the records (for embedding). */
export function collectPhotoUris(tables: Record<BackupTable, BackupRow[]>): string[] {
  const uris = new Set<string>();
  const add = (v: unknown) => {
    if (typeof v === 'string' && v.startsWith('file://')) uris.add(v);
  };
  // Tombstoned records keep their row for sync but their photos are not
  // embedded — nothing will ever display them again.
  for (const c of tables.customers) if (!c.deletedAt) add(c.avatar);
  for (const j of tables.jobs) {
    if (j.deletedAt) continue;
    add(j.samplePhotoUri);
    if (typeof j.photoUris === 'string' && j.photoUris) {
      try {
        const parsed = JSON.parse(j.photoUris);
        if (Array.isArray(parsed)) parsed.forEach(add);
      } catch { /* validated elsewhere */ }
    }
  }
  for (const img of tables.job_images) if (!img.deletedAt) add(img.uri);
  // Studio concept images live inside a JSON blob: [{ id, uri, prompt, … }].
  for (const concept of tables.studio_concepts) {
    if (concept.deletedAt) continue;
    for (const image of parseConceptImages(concept.images)) add(image?.uri);
  }
  for (const m of tables.studio_chat_messages ?? []) if (!m.deletedAt) add(m.imageUri);
  for (const s of tables.settings) {
    if (s.key === 'profilePhotoUri') add(s.value);
  }
  return [...uris];
}

/**
 * Rewrite photo URIs in table rows after restored photos land at new paths.
 * Returns new tables; input is not mutated. URIs without a replacement
 * (photo missing from backup) are left as-is so nothing else breaks.
 */
export function rewritePhotoUris(
  tables: Record<BackupTable, BackupRow[]>,
  uriMap: Map<string, string>
): Record<BackupTable, BackupRow[]> {
  if (uriMap.size === 0) return tables;
  const mapUri = (v: string | number | null | undefined) =>
    typeof v === 'string' && uriMap.has(v) ? uriMap.get(v)! : v;
  const out = {} as Record<BackupTable, BackupRow[]>;
  for (const table of BACKUP_TABLES) {
    out[table] = (tables[table] ?? []).map((row) => {
      const r = { ...row };
      if (table === 'customers') r.avatar = mapUri(r.avatar) ?? null;
      if (table === 'job_images') r.uri = mapUri(r.uri) ?? r.uri;
      if (table === 'studio_concepts' && typeof r.images === 'string' && r.images) {
        const images = parseConceptImages(r.images);
        if (images.length > 0) {
          r.images = JSON.stringify(
            images.map((image) =>
              image && typeof image.uri === 'string' && uriMap.has(image.uri)
                ? { ...image, uri: uriMap.get(image.uri)! }
                : image
            )
          );
        }
      }
      if (table === 'studio_chat_messages') r.imageUri = mapUri(r.imageUri) ?? null;
      if (table === 'settings' && r.key === 'profilePhotoUri') r.value = mapUri(r.value) ?? r.value;
      if (table === 'jobs') {
        r.samplePhotoUri = mapUri(r.samplePhotoUri) ?? null;
        if (typeof r.photoUris === 'string' && r.photoUris) {
          try {
            const parsed = JSON.parse(r.photoUris);
            if (Array.isArray(parsed)) {
              r.photoUris = JSON.stringify(parsed.map((p: string) => uriMap.get(p) ?? p));
            }
          } catch { /* leave untouched */ }
        }
      }
      return r;
    });
  }
  return out;
}
