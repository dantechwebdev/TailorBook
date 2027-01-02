import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import * as DocumentPicker from 'expo-document-picker';
import { Platform } from 'react-native';
import { getDatabase, reseedOutbox } from '../../utils/database';
import { ensurePhotosDir } from '../../utils/photoStorage';
import { generateId } from '../../utils/helpers';
import {
  BACKUP_FORMAT,
  BACKUP_TABLES,
  BACKUP_VERSION,
  BackupRow,
  BackupTable,
  TABLE_COLUMNS,
  TailorBookBackup,
  collectPhotoUris,
  parseAndValidateBackup,
  rewritePhotoUris,
  summarizeBackup,
  BackupSummary,
} from './backupFormat';

// Local backup: export the full record book to one shareable JSON file
// (photos embedded), restore it on any phone. No account, no cloud — the
// tailor keeps the file wherever they trust (WhatsApp to self, Drive...).

const APP_VERSION = '1.0.5';
export const LAST_BACKUP_KEY = 'lastBackupAt';

function assertNative() {
  if (Platform.OS === 'web' || !FileSystem.documentDirectory) {
    throw new Error('Backup and restore work in the TailorBook Android app, not in the web preview.');
  }
}

async function readAllTables(): Promise<Record<BackupTable, BackupRow[]>> {
  const db = await getDatabase();
  const tables = {} as Record<BackupTable, BackupRow[]>;
  for (const table of BACKUP_TABLES) {
    tables[table] = await db.getAllAsync<BackupRow>(`SELECT * FROM ${table}`);
  }
  return tables;
}

export interface ExportResult {
  fileUri: string;
  fileName: string;
  summary: BackupSummary;
  /** True when the share sheet was shown; false if sharing is unavailable
   *  and the file was only saved inside the app. */
  shared: boolean;
}

export async function exportBackup(): Promise<ExportResult> {
  assertNative();
  const tables = await readAllTables();

  const photos: TailorBookBackup['photos'] = [];
  const missingPhotos: string[] = [];
  for (const uri of collectPhotoUris(tables)) {
    try {
      const info = await FileSystem.getInfoAsync(uri);
      if (!info.exists) {
        missingPhotos.push(uri);
        continue;
      }
      const base64 = await FileSystem.readAsStringAsync(uri, {
        encoding: FileSystem.EncodingType.Base64,
      });
      const fileName = uri.split('/').pop() || `${generateId()}.jpg`;
      photos.push({ uri, fileName, base64 });
    } catch {
      missingPhotos.push(uri);
    }
  }

  const backup: TailorBookBackup = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    appVersion: APP_VERSION,
    tables,
    photos,
    missingPhotos,
  };

  const stamp = backup.exportedAt.slice(0, 10);
  const fileName = `tailorbook-backup-${stamp}.json`;
  const dir = `${FileSystem.documentDirectory}backups/`;
  const dirInfo = await FileSystem.getInfoAsync(dir);
  if (!dirInfo.exists) await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
  const fileUri = `${dir}${fileName}`;
  await FileSystem.writeAsStringAsync(fileUri, JSON.stringify(backup), {
    encoding: FileSystem.EncodingType.UTF8,
  });

  // Remember when the last backup was made (shown on Home + Account).
  try {
    const db = await getDatabase();
    await db.runAsync('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [
      LAST_BACKUP_KEY,
      backup.exportedAt,
    ]);
  } catch { /* non-fatal */ }

  let shared = false;
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(fileUri, {
      mimeType: 'application/json',
      dialogTitle: 'Save your TailorBook backup',
      UTI: 'public.json',
    });
    shared = true;
  }

  return { fileUri, fileName, summary: summarizeBackup(backup), shared };
}

export async function getLastBackupAt(): Promise<string | null> {
  try {
    const db = await getDatabase();
    const row = await db.getFirstAsync<{ value: string }>(
      'SELECT value FROM settings WHERE key = ?',
      [LAST_BACKUP_KEY]
    );
    return row?.value ?? null;
  } catch {
    return null;
  }
}

export interface PickedBackup {
  backup: TailorBookBackup;
  summary: BackupSummary;
  fileName: string;
}

/** Let the tailor pick a backup file and validate it fully. Returns null
 *  if they cancel. Throws with a readable message if the file is bad.
 *  Live data is not touched here. */
export async function pickBackupFile(): Promise<PickedBackup | null> {
  assertNative();
  const result = await DocumentPicker.getDocumentAsync({
    type: ['application/json', 'text/plain', '*/*'],
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (result.canceled || !result.assets?.length) return null;
  const asset = result.assets[0];
  const text = await FileSystem.readAsStringAsync(asset.uri, {
    encoding: FileSystem.EncodingType.UTF8,
  });
  const backup = parseAndValidateBackup(text);
  return { backup, summary: summarizeBackup(backup), fileName: asset.name || 'backup.json' };
}

/**
 * Replace ALL current records with the backup's, in one transaction: if
 * anything fails mid-restore, the existing record book is left untouched.
 * Photos are written to permanent storage first and URIs rewritten.
 * Reminder OS-notification ids are cleared (they belong to the old phone);
 * the store re-reconciles reminders after restore.
 */
export async function restoreBackup(backup: TailorBookBackup): Promise<BackupSummary> {
  assertNative();

  // 1) Write embedded photos to permanent storage, build old->new URI map.
  const uriMap = new Map<string, string>();
  if (backup.photos.length) {
    const photosDir = await ensurePhotosDir();
    for (const photo of backup.photos) {
      const safeName = photo.fileName.replace(/[^A-Za-z0-9._-]/g, '_');
      const dest = `${photosDir}restored-${generateId()}-${safeName}`;
      await FileSystem.writeAsStringAsync(dest, photo.base64, {
        encoding: FileSystem.EncodingType.Base64,
      });
      uriMap.set(photo.uri, dest);
    }
  }

  let tables = rewritePhotoUris(backup.tables, uriMap);
  // Notification identifiers from another phone are meaningless here.
  tables = {
    ...tables,
    job_reminders: tables.job_reminders.map((r) => ({ ...r, notifIdentifier: null })),
    scratch_notes: tables.scratch_notes.map((r) => ({ ...r, notifIdentifier: null })),
  };

  // 2) Swap the data atomically.
  const db = await getDatabase();
  // Device preferences: if the backup predates appearance/notifications
  // settings, keep this phone's current choices instead of silently
  // resetting the theme on restore.
  const backupSettingKeys = new Set(tables.settings.map((r) => String(r.key)));
  const preservedPrefs: { key: string; value: string }[] = [];
  for (const key of ['appearance', 'notificationsEnabled']) {
    if (!backupSettingKeys.has(key)) {
      const row = await db.getFirstAsync<{ value: string }>(
        'SELECT value FROM settings WHERE key = ?', [key]
      );
      if (row) preservedPrefs.push({ key, value: row.value });
    }
  }
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM sync_outbox');
    for (const table of [...BACKUP_TABLES].reverse()) {
      await db.runAsync(`DELETE FROM ${table}`);
    }
    for (const table of BACKUP_TABLES) {
      const columns = TABLE_COLUMNS[table];
      const placeholders = columns.map(() => '?').join(', ');
      for (const row of tables[table]) {
        await db.runAsync(
          `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${placeholders})`,
          columns.map((c) => row[c] ?? null)
        );
      }
    }
    for (const pref of preservedPrefs) {
      await db.runAsync('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [
        pref.key, pref.value,
      ]);
    }
    // Restored history queues for the account exactly like existing
    // history did after the Phase A update.
    await reseedOutbox(db);
  });

  return summarizeBackup(backup);
}
