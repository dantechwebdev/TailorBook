import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  sanitizeHtml, htmlToPlain, plainToHtml, noteHtml, wordCount, noteTitle,
  buildPdfHtml, pdfFileName, reminderPresets,
} = require('../test-dist/src/services/scratch/richText.js');
const { parseAndValidateBackup, BACKUP_FORMAT, BACKUP_VERSION } =
  require('../test-dist/src/services/backup/backupFormat.js');

test('rich formatting survives sanitize round-trip', () => {
  const html = '<p><b>Bold</b> <i>italic</i> <u>under</u> ' +
    '<span style="font-size:21px;color:#6a5bb5">big purple</span></p>' +
    '<ul><li>one</li><li>two</li></ul>' +
    '<p style="text-align:center"><a href="https://example.com/design">link</a></p>';
  const clean = sanitizeHtml(html);
  assert.match(clean, /<b>Bold<\/b>/);
  assert.match(clean, /font-size:21px/);
  assert.match(clean, /color:#6a5bb5/);
  assert.match(clean, /<ul><li>one<\/li>/);
  assert.match(clean, /href="https:\/\/example\.com\/design"/);
  assert.equal(sanitizeHtml(clean), clean);
});

test('sanitizer strips scripts, handlers and unsafe links', () => {
  const dirty = '<script>alert(1)</script><p onclick="x()">hi</p>' +
    '<a href="javascript:alert(1)">bad</a><img src=x onerror=alert(1)>' +
    '<span style="color:red;position:fixed">styled</span>';
  const clean = sanitizeHtml(dirty);
  assert.doesNotMatch(clean, /script|onclick|javascript|img|position/);
  assert.match(clean, /hi/);
});

test('plain mirror, legacy notes and word count', () => {
  assert.equal(htmlToPlain('<p>First</p><ul><li>lace</li><li>zip</li></ul>'),
    'First\n• lace\n• zip');
  assert.equal(noteHtml(undefined, 'Old plain note'), '<p>Old plain note</p>');
  assert.equal(noteHtml('<p><b>New</b></p>', 'ignored'), '<p><b>New</b></p>');
  assert.equal(plainToHtml('a\nb\n\nc'), '<p>a<br>b</p><p>c</p>');
  assert.equal(wordCount('  three little words '), 3);
  assert.equal(wordCount(''), 0);
  assert.equal(noteTitle('', 'Agbada for Saturday\nblue lace'), 'Agbada for Saturday');
  assert.equal(noteTitle('My title', 'body'), 'My title');
});

test('PDF html is styled, escaped and named plainly', () => {
  const pdf = buildPdfHtml('Agbada <ideas>', 'Thursday', '<p><b>Blue</b> lace</p>');
  assert.match(pdf, /Agbada &lt;ideas&gt;/);
  assert.match(pdf, /<b>Blue<\/b>/);
  assert.match(pdf, /Made with TailorBook/);
  assert.equal(pdfFileName('Agbada for Saturday!'), 'agbada-for-saturday.pdf');
  assert.equal(pdfFileName(''), 'tailorbook-note.pdf');
});

test('reminder presets are plain and in the future', () => {
  const now = new Date('2026-12-31T10:00:00');
  const presets = reminderPresets(now);
  assert.deepEqual(presets.map((p) => p.label),
    ['In 1 hour', 'Tonight', 'Tomorrow morning', 'In 1 week']);
  for (const p of presets) assert.ok(p.date > now, p.label);
});

test('backup round-trip keeps rich note; old backup still restores', () => {
  const base = {
    format: BACKUP_FORMAT, version: BACKUP_VERSION,
    exportedAt: '2026-12-31T10:00:00.000Z', appVersion: '1.0.4', photos: [], missingPhotos: [],
    tables: {
      customers: [], measurements: [], jobs: [], notifications: [], settings: [],
      job_reminders: [], job_images: [], studio_concepts: [], studio_chat_messages: [],
      scratch_notes: [{
        id: 'n1', text: 'Blue lace', title: 'Agbada', content: '<p><b>Blue</b> lace</p>',
        reminderAt: null, notifIdentifier: null, isDone: 0,
        createdAt: '2026-12-31T09:00:00.000Z', updatedAt: '2026-12-31T09:30:00.000Z',
      }],
    },
  };
  const parsed = parseAndValidateBackup(JSON.stringify(base));
  assert.equal(parsed.tables.scratch_notes[0].content, '<p><b>Blue</b> lace</p>');
  assert.equal(parsed.tables.scratch_notes[0].title, 'Agbada');

  const old = JSON.parse(JSON.stringify(base));
  delete old.tables.scratch_notes[0].title;
  delete old.tables.scratch_notes[0].content;
  const parsedOld = parseAndValidateBackup(JSON.stringify(old));
  assert.equal(parsedOld.tables.scratch_notes[0].text, 'Blue lace');
});

const templates = require('../test-dist/src/services/scratch/templates.js');
test('invoice money is kobo-safe and balance is exact', () => {
  assert.equal(templates.parseMoneyToKobo('₦12,500.50'), 1250050);
  assert.equal(templates.parseMoneyToKobo('0.1') + templates.parseMoneyToKobo('0.2'), 30);
  assert.equal(templates.formatNaira(1250050), '₦12,500.50');
  const inv = { ...templates.defaultInvoice('Ada Styles'), customerName:'Tunde',
    items:[{description:'Sewing',amountKobo:templates.parseMoneyToKobo('45000')},{description:'Embroidery',amountKobo:templates.parseMoneyToKobo('7500.25')}],
    depositKobo:templates.parseMoneyToKobo('20000') };
  const t = templates.invoiceTotals(inv);
  assert.equal(t.totalKobo, 5250025); assert.equal(t.balanceKobo, 3250025);
  assert.match(templates.templatePlain('invoice', inv), /Balance due: ₦32,500.25/);
  const pdf = templates.buildTemplatePdfHtml('invoice', {...inv, kind:'receipt'}, 'Thursday');
  assert.match(pdf, /Receipt — Tunde/); assert.match(pdf, /Balance remaining/); assert.match(pdf, /Ada Styles/);
});
test('price list and design note templates render and parse', () => {
  const pl = templates.defaultPriceList('Ada Styles');
  pl.rows[0].amountKobo = templates.parseMoneyToKobo('35000');
  assert.match(templates.templatePlain('price_list', pl), /Senator: ₦35,000/);
  assert.match(templates.buildTemplatePdfHtml('price_list', pl, 'Today'), /Price list/);
  const d = templates.defaultDesignNote();
  Object.assign(d, {customerName:'Funmi', outfit:'Gown', fabric:'lace', checklist:{cut:true,sew:false,fit:false,finish:false}});
  assert.match(templates.templatePlain('design_note', d), /Done: cut/);
  const parsed = templates.parseTemplatePayload('design_note', JSON.stringify(d));
  assert.equal(parsed.customerName, 'Funmi');
  assert.equal(templates.parseTemplatePayload('note', '{}'), null);
});
test('template payload survives backup round-trip, old backups still parse', () => {
  const payload = JSON.stringify(templates.defaultInvoice('Ada Styles'));
  const base = {
    format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: NOW2, appVersion: '1.0.4', photos: [], missingPhotos: [],
    tables: { customers: [], measurements: [], jobs: [], notifications: [], settings: [],
      job_reminders: [], job_images: [], studio_concepts: [], studio_chat_messages: [],
      scratch_notes: [{ id:'n2', text:'Invoice', title:'Invoice', content:'<p>x</p>', noteType:'invoice', payload,
        reminderAt:null, notifIdentifier:null, isDone:0, createdAt:NOW2, updatedAt:NOW2 }] },
  };
  const parsed = parseAndValidateBackup(JSON.stringify(base));
  assert.equal(parsed.tables.scratch_notes[0].noteType, 'invoice');
  assert.equal(parsed.tables.scratch_notes[0].payload, payload);
});
const NOW2 = '2026-12-31T10:00:00.000Z';

const { createLatestSaver } = require('../test-dist/src/services/scratch/autosave.js');

test('autosave writes the newest edit, never one edit behind', async () => {
  const written = [];
  const saver = createLatestSaver(async (v) => { written.push(v); });
  saver.edit({ amount: 100 });
  saver.edit({ amount: 200 });
  saver.edit({ amount: 300 });
  assert.equal(saver.isDirty(), true);
  // Timer fire / editor close flushes the final edit.
  assert.equal(await saver.flush(), true);
  assert.deepEqual(written, [{ amount: 300 }]);
  assert.equal(saver.isDirty(), false);
  // Flushing again with nothing new writes nothing.
  assert.equal(await saver.flush(), true);
  assert.equal(written.length, 1);
});

test('an edit landing during a save is persisted before flush resolves', async () => {
  const written = [];
  let release;
  const saver = createLatestSaver(async (v) => {
    written.push(v);
    if (written.length === 1) await new Promise((r) => { release = r; });
  });
  saver.edit('first');
  const flushing = saver.flush();
  saver.edit('final');
  release();
  assert.equal(await flushing, true);
  assert.deepEqual(written, ['first', 'final']);
  assert.equal(saver.isDirty(), false);
});

test('a failed save stays dirty and is reported, not looped', async () => {
  let calls = 0;
  const saver = createLatestSaver(async () => { calls += 1; throw new Error('disk'); });
  saver.edit('x');
  assert.equal(await saver.flush(), false);
  assert.equal(calls, 1);
  assert.equal(saver.isDirty(), true);
  saver.reset();
  assert.equal(saver.isDirty(), false);
  assert.equal(await saver.flush(), true);
});

test('design note cannot become a phoneless or zero-price job', () => {
  const d = templates.defaultDesignNote();
  let check = templates.designNoteJobCheck(d);
  assert.equal(check.ok, false);
  assert.deepEqual(check.missing,
    ['customer name', 'customer phone number', 'outfit', 'price']);
  Object.assign(d, { customerName: 'Funmi', outfit: 'Gown' });
  check = templates.designNoteJobCheck(d);
  assert.deepEqual(check.missing, ['customer phone number', 'price']);
  // Existing customer's saved phone counts; price still required.
  check = templates.designNoteJobCheck(d, { phone: '08031234567' });
  assert.deepEqual(check.missing, ['price']);
  assert.equal(check.phone, '08031234567');
  d.priceKobo = templates.parseMoneyToKobo('45000');
  d.depositKobo = templates.parseMoneyToKobo('20000');
  check = templates.designNoteJobCheck(d, { phone: '08031234567' });
  assert.equal(check.ok, true);
  assert.equal(check.price, 45000);
  assert.equal(check.deposit, 20000);
  assert.equal(check.balance, 25000);
  // Deposit can never exceed price.
  d.depositKobo = templates.parseMoneyToKobo('99999');
  assert.equal(templates.designNoteJobCheck(d, { phone: '08031234567' }).balance, 0);
});

test('scratch templates format money in the chosen currency', () => {
  assert.equal(templates.formatNaira(1250050, '$'), '$12,500.50');
  assert.equal(templates.formatNaira(500000, 'KSh'), 'KSh 5,000');
  const inv = { ...templates.defaultInvoice('Ada Styles'), customerName: 'Tunde',
    items: [{ description: 'Sewing', amountKobo: 4500000 }], depositKobo: 2000000 };
  assert.match(templates.templatePlain('invoice', inv, '£'), /Total: £45,000/);
  assert.match(templates.templateBodyHtml('invoice', inv, '£'), /£25,000/);
  assert.match(templates.buildTemplatePdfHtml('invoice', inv, 'Today', '£'), /£45,000/);
  assert.equal(templates.parseMoneyToKobo('$12,500'), 1250000);
});

test('scratch screen flushes on close and opens the converted job', () => {
  const src = require('node:fs').readFileSync('src/screens/scratchpad/ScratchPadScreen.tsx', 'utf8');
  assert.match(src, /createLatestSaver/);
  assert.match(src, /await saver\.flush\(\);/);
  assert.match(src, /designNoteJobCheck\(d, matched\)/);
  assert.match(src, /screen: 'JobDetail', params: \{ jobId \}/);
  assert.doesNotMatch(src, /price:0,deposit:0/);
  assert.doesNotMatch(src, /Already turned into a job/);
});
