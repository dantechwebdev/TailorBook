import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const sync = require('../test-dist/src/services/sync/syncLogic.js');
const account = require('../test-dist/src/services/account/accountLogic.js');
const appUpdate = require('../test-dist/src/services/appupdate/appUpdateLogic.js');
const flags = require('../test-dist/src/services/flags/flagsLogic.js');
const success = require('../test-dist/src/services/success/successLogic.js');
const backup = require('../test-dist/src/services/backup/backupFormat.js');

// ─── UUIDv7 ───────────────────────────────────────────────────────────────────

test('uuidv7 has version 7 shape and embeds its timestamp', () => {
  const nowMs = Date.UTC(2027, 0, 1, 10, 0, 0);
  const id = sync.uuidv7({ nowMs });
  assert.ok(sync.isUuidV7(id), id);
  assert.equal(sync.uuidV7TimestampMs(id), nowMs);
  assert.equal(sync.isUuidV7('m5x2k9abc123'), false);
  assert.equal(sync.uuidV7TimestampMs('not-an-id'), null);
});

test('uuidv7 ids are unique and sort in creation order across time', () => {
  const ids = new Set();
  let previous = '';
  for (let i = 0; i < 500; i++) {
    const id = sync.uuidv7({ nowMs: 1_800_000_000_000 + i });
    assert.ok(!ids.has(id));
    assert.ok(id > previous, `${id} should sort after ${previous}`);
    ids.add(id);
    previous = id;
  }
  const burst = new Set(Array.from({ length: 1000 }, () => sync.uuidv7()));
  assert.equal(burst.size, 1000);
});

// ─── Outbox compaction ────────────────────────────────────────────────────────

test('outbox keeps only the latest state per record', () => {
  const t = (s) => `2027-01-01T10:00:${String(s).padStart(2, '0')}.000Z`;
  let entries = [];
  entries = sync.appendToOutbox(entries, sync.makeOutboxEntry('customers', 'c1', 'create', { id: 'c1', name: 'Ada' }, t(1)));
  entries = sync.appendToOutbox(entries, sync.makeOutboxEntry('jobs', 'j1', 'create', { id: 'j1' }, t(2)));
  entries = sync.appendToOutbox(entries, sync.makeOutboxEntry('customers', 'c1', 'update', { id: 'c1', name: 'Adaeze' }, t(3)));
  entries = sync.appendToOutbox(entries, sync.makeOutboxEntry('customers', 'c1', 'delete', { id: 'c1', deletedAt: t(4) }, t(4)));
  assert.equal(entries.length, 2);
  const customer = entries.find((e) => e.recordId === 'c1');
  assert.equal(customer.operation, 'delete');
  assert.equal(JSON.parse(customer.payloadJson).deletedAt, t(4));
  // Chronological order preserved for the survivors.
  assert.deepEqual(entries.map((e) => e.recordId), ['j1', 'c1']);
});

test('compactOutbox collapses a seeded history with later edits', () => {
  const mk = (recordId, operation, at) =>
    sync.makeOutboxEntry('jobs', recordId, operation, { id: recordId }, at);
  const compacted = sync.compactOutbox([
    mk('j1', 'create', '2027-01-01T00:00:00.000Z'),
    mk('j2', 'create', '2027-01-01T00:01:00.000Z'),
    mk('j1', 'update', '2027-01-01T00:02:00.000Z'),
  ]);
  assert.equal(compacted.length, 2);
  assert.equal(compacted.find((e) => e.recordId === 'j1').operation, 'update');
});

// ─── Soft deletes + settings split ────────────────────────────────────────────

test('liveOnly hides tombstones, keeps live records', () => {
  const rows = [
    { id: 'a', deletedAt: null },
    { id: 'b', deletedAt: '2027-01-01T00:00:00.000Z' },
    { id: 'c' },
  ];
  assert.deepEqual(sync.liveOnly(rows).map((r) => r.id), ['a', 'c']);
  assert.ok(sync.isLiveRecord(rows[0]));
  assert.ok(!sync.isLiveRecord(rows[1]));
});

test('settings split: profile travels, device choices stay', () => {
  const { profile, device } = sync.splitSettings({
    shopName: 'Ada Stitches',
    tailorName: 'Ada',
    currency: '₦',
    appearance: 'dark',
    notificationsEnabled: '1',
    onboardingComplete: '1',
    lastBackupAt: '2027-01-01T00:00:00.000Z',
  });
  assert.deepEqual(Object.keys(profile).sort(), ['currency', 'shopName', 'tailorName']);
  assert.ok(device.appearance && device.onboardingComplete);
  assert.ok(sync.touchesProfileSettings({ shopName: 'x' }));
  assert.ok(!sync.touchesProfileSettings({ appearance: 'light' }));
});

// ─── Media content-hash keys ──────────────────────────────────────────────────

test('sha256 matches published vectors', () => {
  assert.equal(
    sync.sha256Hex(''),
    'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
  );
  assert.equal(
    sync.sha256Hex('abc'),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
  );
});

test('media keys derive from content and from hash file names', () => {
  const base64 = Buffer.from('fake-jpeg-bytes').toString('base64');
  const key = sync.remoteKeyForBase64(base64, 'jpg');
  assert.match(key, /^media\/[0-9a-f]{64}\.jpg$/);
  // Same content, same key — dedupe by construction.
  assert.equal(key, sync.remoteKeyForBase64(base64, '.JPG'));
  const hash = key.split('/')[1].split('.')[0];
  assert.equal(
    sync.remoteKeyFromUri(`file:///data/photos/${hash}.jpg`),
    key
  );
  assert.equal(sync.remoteKeyFromUri('file:///data/photos/IMG_0001.jpg'), null);
  assert.equal(sync.contentHashFileName(hash, 'png'), `${hash}.png`);
});

// ─── Database wiring (source-level, like the plain-language suite) ────────────

test('native database: soft deletes, outbox in every mutation, no hard record deletes', () => {
  const src = readFileSync('src/utils/database.ts', 'utf8');
  // Record tables are never hard-deleted outside backup restore.
  assert.ok(!/DELETE FROM (customers|jobs|measurements|job_reminders|scratch_notes|job_images|studio_concepts|studio_chat_messages|studio_chat_threads)\b/.test(src));
  for (const table of sync.SYNCABLE_TABLES) {
    assert.ok(src.includes(`'${table}'`), `outbox wiring for ${table}`);
  }
  assert.match(src, /CREATE TABLE IF NOT EXISTS sync_outbox/);
  assert.match(src, /deletedAt IS NULL/);
  assert.match(src, /withTransactionAsync/);
  // Additive migrations for every syncable table.
  for (const table of ['customers', 'measurements', 'jobs', 'job_reminders', 'scratch_notes', 'job_images', 'studio_concepts', 'studio_chat_messages', 'studio_chat_threads']) {
    assert.ok(src.includes(`ALTER TABLE ${table} ADD COLUMN deletedAt`), table);
  }
  for (const table of ['job_reminders', 'job_images', 'studio_concepts', 'studio_chat_messages']) {
    assert.ok(src.includes(`ALTER TABLE ${table} ADD COLUMN updatedAt`), table);
  }
});

test('web mirror keeps the same soft-delete and outbox behaviour', () => {
  const src = readFileSync('src/utils/database.web.ts', 'utf8');
  assert.match(src, /syncOutbox/);
  assert.match(src, /liveOnly/);
  assert.ok(!/\.filter\(\(c\) => c\.id !== id\)/.test(src));
  for (const fn of ['getOutboxEntries', 'countOutboxEntries', 'removeOutboxEntries', 'markOutboxAttempts', 'deleteMeasurement']) {
    assert.ok(src.includes(`export async function ${fn}`), fn);
    assert.ok(
      readFileSync('src/utils/database.ts', 'utf8').includes(`export async function ${fn}`),
      `native ${fn}`
    );
  }
});

test('new records get UUIDv7 ids through generateId', () => {
  const helpers = readFileSync('src/utils/helpers.ts', 'utf8');
  assert.match(helpers, /return uuidv7\(\)/);
});

// ─── Backup old + new round-trip ──────────────────────────────────────────────

const NOW = '2027-01-01T10:00:00.000Z';

function v1Backup() {
  return {
    format: backup.BACKUP_FORMAT,
    version: 1,
    exportedAt: NOW,
    appVersion: '1.0.5',
    tables: {
      customers: [
        { id: 'old1', name: 'Adaeze Okafor', phone: '08031234567', whatsappPhone: null, notes: null, avatar: null, createdAt: NOW, updatedAt: NOW },
      ],
      measurements: [],
      jobs: [
        {
          id: 'oldjob', customerId: 'old1', customerName: 'Adaeze Okafor', customerPhone: null,
          outfitType: 'Gown', style: null, fabric: 'Ankara', deliveryDate: '2027-01-05',
          deliveryType: 'pickup', deliveryAddress: null, price: 50000, deposit: 20000,
          balance: 30000, status: 'Sewing', measurementId: null, samplePhotoUri: null,
          photoUris: null, notes: null, createdAt: NOW, updatedAt: NOW,
        },
      ],
      notifications: [],
      settings: [{ key: 'shopName', value: 'Ada Stitches' }],
      job_reminders: [
        { id: 'r1', jobId: 'oldjob', scheduledAt: NOW, label: '', daysBefore: 1, repeatEvery: 0, notifIdentifier: 'x', createdAt: NOW },
      ],
      scratch_notes: [],
      job_images: [
        { id: 'img1', jobId: 'oldjob', category: 'reference', uri: 'file:///photos/a.jpg', caption: null, sourceConceptId: null, createdAt: NOW },
      ],
      studio_concepts: [],
      studio_chat_messages: [],
      studio_chat_threads: [
        { threadKey: 'free-1', title: 'Agbada ideas', saved: 1, createdAt: NOW, updatedAt: NOW },
        { threadKey: 'free-2', title: 'Suit ideas', saved: 1, createdAt: NOW, updatedAt: NOW },
      ],
    },
    photos: [],
    missingPhotos: [],
  };
}

test('v1 backup still validates; updatedAt backfills, ids untouched', () => {
  const parsed = backup.parseAndValidateBackup(JSON.stringify(v1Backup()));
  assert.equal(parsed.version, 1);
  assert.equal(parsed.tables.customers[0].id, 'old1');
  assert.equal(parsed.tables.job_images[0].updatedAt, NOW);
  assert.equal(parsed.tables.job_reminders[0].updatedAt, NOW);
  assert.equal(parsed.tables.studio_chat_threads.length, 2);
});

test('v2 backup round-trips tombstones and media keys; summary counts live only', () => {
  const data = v1Backup();
  data.version = backup.BACKUP_VERSION;
  data.tables.customers[0].remoteKey = `media/${'a'.repeat(64)}.jpg`;
  data.tables.customers.push({
    id: 'gone1', name: 'Deleted Person', phone: '08030000000', whatsappPhone: null,
    notes: null, avatar: 'file:///photos/gone.jpg', remoteKey: null,
    createdAt: NOW, updatedAt: NOW, deletedAt: NOW,
  });
  data.tables.jobs[0].photoRemoteKeys = JSON.stringify([`media/${'b'.repeat(64)}.jpg`]);
  data.tables.jobs[0].deletedAt = null;
  const parsed = backup.parseAndValidateBackup(JSON.stringify(data));
  assert.equal(parsed.tables.customers[1].deletedAt, NOW);
  assert.equal(parsed.tables.customers[0].remoteKey, `media/${'a'.repeat(64)}.jpg`);
  assert.equal(backup.summarizeBackup(parsed).customers, 1);
  // Tombstone photos are not embedded.
  assert.ok(!backup.collectPhotoUris(parsed.tables).includes('file:///photos/gone.jpg'));
  // Re-export shape validates again (round-trip).
  const again = backup.parseAndValidateBackup(JSON.stringify({ ...data, tables: parsed.tables }));
  assert.equal(again.tables.customers.length, 2);
});

// ─── Account logic ────────────────────────────────────────────────────────────

test('email, password and code checks speak plainly', () => {
  assert.equal(account.emailProblem('ada@example.com'), null);
  assert.match(account.emailProblem('ada@'), /does not look complete/);
  assert.match(account.passwordProblem('short'), /at least 8/);
  assert.equal(account.passwordProblem('longenough'), null);
  assert.equal(account.codeProblem('123456'), null);
  assert.match(account.codeProblem('123'), /6 numbers/);
  assert.equal(account.normalizeCode('12 34-56'), '123456');
  assert.equal(account.normalizeEmail('  Ada@Example.COM '), 'ada@example.com');
});

test('session parsing accepts the contract shape and variants', () => {
  const session = account.parseSession({
    accessToken: 'a1',
    refreshToken: 'r1',
    expiresIn: 3600,
    user: { id: 'u1', email: 'ada@example.com', displayName: 'Ada', provider: 'google' },
  }, 1_000_000);
  assert.equal(session.user.provider, 'google');
  assert.equal(session.expiresAt, 1_000_000 + 3_600_000);
  assert.equal(account.parseSession({ needsVerification: true }), null);
  assert.ok(account.needsVerification({ needsVerification: true }));
  assert.ok(account.needsVerification({ error: 'Please verify your email' }));
});

test('auth errors never show technical words', () => {
  const banned = /\b(token|worker|api|server|url|json|database|endpoint|sync|oauth|jwt)\b/i;
  const cases = [
    [0, null, 'create'],
    [401, { error: 'invalid token' }, 'signIn'],
    [409, { error: 'email already registered' }, 'create'],
    [400, { error: 'invalid code' }, 'code'],
    [429, null, 'code'],
    [500, { message: 'database exploded at /v1/auth' }, 'signIn'],
    [400, { message: 'That password is too weak.' }, 'create'],
  ];
  for (const [status, body, context] of cases) {
    const message = account.plainAuthError(status, body, context);
    assert.ok(!banned.test(message), message);
    assert.ok(message.length > 10);
  }
  assert.match(account.plainAuthError(409, null, 'create'), /already exists/);
});

test('save status says Saved online or Waiting, plainly', () => {
  assert.equal(account.saveStatus(0, null).label, 'Saved online');
  const waiting = account.saveStatus(3, null);
  assert.equal(waiting.label, 'Waiting');
  assert.match(waiting.detail, /3 changes/);
  assert.deepEqual(account.acceptedEntryIds({ accepted: ['a', 'b'] }), ['a', 'b']);
  assert.equal(account.acceptedEntryIds({ ok: true }), null);
});

// ─── App update prompt ────────────────────────────────────────────────────────

test('version comparison', () => {
  assert.equal(appUpdate.compareVersions('1.0.5', '1.0.5'), 0);
  assert.equal(appUpdate.compareVersions('1.0.5', '1.1.0'), -1);
  assert.equal(appUpdate.compareVersions('2.0', '1.9.9'), 1);
  assert.equal(appUpdate.compareVersions('v1.0.6', '1.0.5'), 1);
});

test('update decision: none, optional, blocking, frequency cap', () => {
  const info = appUpdate.parseAppUpdate({
    latestVersion: '1.1.0',
    minSupportedVersion: '1.0.0',
    storeUrl: 'https://play.google.com/store/apps/details?id=com.tailorbook.app',
  });
  assert.equal(appUpdate.updateDecision('1.1.0', info, null).kind, 'none');
  assert.equal(appUpdate.updateDecision('1.0.5', info, null).kind, 'optional');
  assert.equal(appUpdate.updateDecision('0.9.0', info, null).kind, 'blocking');
  const now = Date.now();
  assert.equal(
    appUpdate.updateDecision('1.0.5', info, { version: '1.1.0', dismissedAt: now }, now).kind,
    'none'
  );
  assert.equal(
    appUpdate.updateDecision(
      '1.0.5', info,
      { version: '1.1.0', dismissedAt: now - appUpdate.UPDATE_DISMISS_MS - 1 }, now
    ).kind,
    'optional'
  );
  // A newer version than the dismissed one shows again.
  const newer = appUpdate.parseAppUpdate({ latestVersion: '1.2.0' });
  assert.equal(
    appUpdate.updateDecision('1.0.5', newer, { version: '1.1.0', dismissedAt: now }, now).kind,
    'optional'
  );
  assert.equal(appUpdate.parseAppUpdate({}), null);
  assert.equal(appUpdate.parseAppUpdate(null), null);
});

// ─── Feature flags / free pilot ───────────────────────────────────────────────

test('flags defaults are honest offline: no badge, no invented cap', () => {
  for (const body of [null, undefined, {}, 'nope', { pilotCohort: 'yes' }]) {
    const parsed = flags.parseFlags(body);
    assert.equal(parsed.pilotCohort, false);
    assert.equal(parsed.studioDailyCap, undefined);
    assert.equal(flags.pilotMessage(parsed), null);
    assert.equal(flags.plainCapMessage(parsed), null);
  }
});

test('flags parse pilot cohort and caps in contract and variant shapes', () => {
  const parsed = flags.parseFlags({
    pilotCohort: true,
    studioDailyCap: 24,
    flags: { staffSharing: false },
  });
  assert.equal(parsed.pilotCohort, true);
  assert.equal(parsed.studioDailyCap, 24);
  assert.equal(parsed.switches.staffSharing, false);
  assert.match(flags.pilotMessage(parsed), /early free group/);
  assert.match(flags.plainCapMessage(parsed), /24 AI Studio samples a day/);

  const variant = flags.parseFlags({ cohort: 'pilot', caps: { studioDaily: 8 } });
  assert.equal(variant.pilotCohort, true);
  assert.equal(variant.studioDailyCap, 8);
});

// ─── Success moments ──────────────────────────────────────────────────────────

test('success copy names customer, garment and delivery; variants are stable', () => {
  const ctx = { customerName: 'Adaeze Okafor', garment: 'Gown', deliveryLabel: 'Mon, 5 Jan' };
  const a = success.successCopy('job_created', ctx, 'job-1');
  const b = success.successCopy('job_created', ctx, 'job-1');
  assert.deepEqual(a, b);
  assert.match(a.title, /Adaeze/);
  assert.match(a.title, /Gown/);
  assert.match(a.chip, /Mon, 5 Jan/);
  for (const kind of ['customer_added', 'payment_recorded', 'design_approved', 'invoice_sent', 'cutting_started', 'sewing_started', 'finishing_started', 'measurements_saved', 'ready_pickup', 'job_delivered']) {
    const copy = success.successCopy(kind, { ...ctx, amountLabel: '₦20,000', balanceLabel: '₦30,000' }, 'seed-9');
    assert.ok(copy.title.length > 5 && copy.body.length > 10 && copy.chip.length > 0, kind);
  }
  assert.match(
    success.successCopy('payment_recorded', { customerName: 'Bala Musa', amountLabel: '₦20,000', balanceLabel: '₦30,000' }, 'x').body,
    /₦30,000/
  );
});

test('motion system: tokens, reduced motion, capped stagger, no bounce springs', () => {
  const theme = readFileSync('src/constants/theme.ts', 'utf8');
  assert.match(theme, /pressScale: 0\.98/);
  assert.match(theme, /stagger: \{ step: 40, maxItems: 6/);
  assert.match(theme, /screen: 260/);
  const anim = readFileSync('src/utils/animations.ts', 'utf8');
  assert.match(anim, /useReducedMotion/);
  assert.match(anim, /isReduceMotionEnabled/);
  assert.ok(!/friction: [0-9]/.test(anim), 'no bouncy low-friction springs');
  const sheet = readFileSync('src/components/common/BottomSheet.tsx', 'utf8');
  assert.match(sheet, /Motion\.spring/);
  assert.match(sheet, /reducedMotion/);
});
