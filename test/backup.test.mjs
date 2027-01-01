import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const {
  BACKUP_FORMAT, BACKUP_VERSION, BACKUP_TABLES, TABLE_COLUMNS,
  parseAndValidateBackup, summarizeBackup, collectPhotoUris, rewritePhotoUris,
  BackupValidationError,
} = require('../test-dist/src/services/backup/backupFormat.js');

const NOW = '2026-12-30T12:00:00.000Z';
const PHOTO_URI = 'file:///data/user/0/com.tailorbook.app/files/photos/job1.jpg';

function sampleBackup() {
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: NOW,
    appVersion: '1.0.0',
    tables: {
      customers: [
        { id: 'c1', name: 'Adaeze Okafor', phone: '08031234567', whatsappPhone: null, notes: null, avatar: null, createdAt: NOW, updatedAt: NOW },
        { id: 'c2', name: 'Bala Musa', phone: '08059876543', whatsappPhone: null, notes: 'VIP', avatar: null, createdAt: NOW, updatedAt: NOW },
      ],
      measurements: [
        { id: 'm1', customerId: 'c1', template: 'womens_gown', data: '{"chest":"36"}', label: null, createdAt: NOW, updatedAt: NOW },
      ],
      jobs: [
        {
          id: 'j1', customerId: 'c1', customerName: 'Adaeze Okafor', customerPhone: null,
          outfitType: 'Gown', style: null, fabric: 'Ankara', deliveryDate: '2027-01-05',
          deliveryType: 'pickup', deliveryAddress: null, price: 50000, deposit: 20000,
          balance: 30000, status: 'Sewing', measurementId: 'm1', samplePhotoUri: null,
          photoUris: JSON.stringify([PHOTO_URI]), notes: null, createdAt: NOW, updatedAt: NOW,
        },
      ],
      notifications: [],
      settings: [
        { key: 'shopName', value: 'Ada Stitches' },
        { key: 'onboardingComplete', value: '1' },
        { key: 'profilePhotoUri', value: '' },
      ],
      job_reminders: [
        { id: 'r1', jobId: 'j1', scheduledAt: NOW, label: '', daysBefore: 1, repeatEvery: 0, notifIdentifier: 'old-phone-id', createdAt: NOW, updatedAt: NOW },
      ],
      scratch_notes: [
        { id: 's1', text: 'Buy thread', reminderAt: null, notifIdentifier: null, isDone: 0, createdAt: NOW, updatedAt: NOW },
      ],
      job_images: [],
      studio_concepts: [],
      studio_chat_messages: [],
      studio_chat_threads: [],
    },
    photos: [{ uri: PHOTO_URI, fileName: 'job1.jpg', base64: Buffer.from('fake-jpeg').toString('base64') }],
    missingPhotos: [],
  };
}

test('export -> JSON -> parse round-trip preserves the record book', () => {
  const original = sampleBackup();
  const parsed = parseAndValidateBackup(JSON.stringify(original));
  assert.deepEqual(parsed.tables, original.tables);
  assert.deepEqual(parsed.photos, original.photos);
  assert.deepEqual(summarizeBackup(parsed), {
    exportedAt: NOW, customers: 2, jobs: 1, measurements: 1,
    scratchNotes: 1, photos: 1, missingPhotos: 0,
  });
});

test('photo URIs are collected from jobs for embedding', () => {
  const backup = sampleBackup();
  assert.deepEqual(collectPhotoUris(backup.tables), [PHOTO_URI]);
});

test('restored photo URIs are rewritten, originals untouched', () => {
  const backup = sampleBackup();
  const newUri = 'file:///new-phone/files/photos/restored-job1.jpg';
  const rewritten = rewritePhotoUris(backup.tables, new Map([[PHOTO_URI, newUri]]));
  assert.deepEqual(JSON.parse(rewritten.jobs[0].photoUris), [newUri]);
  assert.deepEqual(JSON.parse(backup.tables.jobs[0].photoUris), [PHOTO_URI]);
});

test('unknown extra columns are ignored (forward compatibility)', () => {
  const backup = sampleBackup();
  backup.tables.customers[0].futureColumn = 'x';
  const parsed = parseAndValidateBackup(JSON.stringify(backup));
  assert.equal('futureColumn' in parsed.tables.customers[0], false);
});

function expectReject(mutate, pattern) {
  const backup = sampleBackup();
  mutate(backup);
  assert.throws(
    () => parseAndValidateBackup(JSON.stringify(backup)),
    (e) => e instanceof BackupValidationError && pattern.test(e.message)
  );
}

test('corrupt and foreign files are rejected with readable errors', () => {
  assert.throws(() => parseAndValidateBackup('not json at all'), /not a TailorBook backup/);
  assert.throws(() => parseAndValidateBackup('{"hello":"world"}'), /not a TailorBook backup/);
  assert.throws(() => parseAndValidateBackup('[1,2,3]'), /not a TailorBook backup/);
});

test('newer-version backup is rejected, not half-restored', () => {
  expectReject((b) => { b.version = BACKUP_VERSION + 1; }, /newer version/);
});

test('damaged records are rejected before any restore', () => {
  expectReject((b) => { delete b.tables.customers[0].name; }, /missing its "name"/);
  expectReject((b) => { b.tables.customers.push({ ...b.tables.customers[0] }); }, /duplicate/);
  expectReject((b) => { b.tables.jobs[0].customerId = 'ghost'; }, /customer who is not in the backup/);
  expectReject((b) => { b.tables.measurements[0].customerId = 'ghost'; }, /measurement belongs/);
  expectReject((b) => { b.tables.jobs[0].status = 'Cancelled'; }, /unknown status/);
  expectReject((b) => { b.tables.jobs[0].balance = -500; }, /invalid balance/);
  expectReject((b) => { b.tables.jobs[0].photoUris = 'not-json'; }, /invalid photo data/);
  expectReject((b) => { b.tables.job_reminders[0].jobId = 'ghost'; }, /reminder belongs/);
  expectReject((b) => { b.photos[0].base64 = '!!!not-base64!!!'; }, /photo inside it is not readable/);
  expectReject((b) => { b.tables.jobs = 'oops'; }, /not a list/);
});

test('backup table columns match the live SQLite schema in database.ts', () => {
  const src = readFileSync(new URL('../src/utils/database.ts', import.meta.url), 'utf8');
  for (const table of BACKUP_TABLES) {
    const match = src.match(new RegExp(`CREATE TABLE IF NOT EXISTS ${table} \\(([\\s\\S]*?)\\n    \\);`));
    assert.ok(match, `table ${table} exists in database.ts`);
    const columns = match[1]
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('FOREIGN KEY'))
      .map((line) => line.split(/\s+/)[0].replace(/,$/, ''));
    assert.deepEqual([...TABLE_COLUMNS[table]].sort(), columns.sort(), `columns for ${table}`);
  }
});
