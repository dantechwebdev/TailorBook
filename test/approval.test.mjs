import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  isApprovedDesign, resolveApprovedDesign, planApproval,
  applyApproval, applyUnapprove, sortJobImages, changedJobImages,
} = require('../test-dist/src/services/studio/approvalLogic.js');
const { TABLE_COLUMNS } = require('../test-dist/src/services/backup/backupFormat.js');

const NOW = '2027-01-01T18:00:00.000Z';
const img = (overrides = {}) => ({
  id: 'i1', jobId: 'j1', category: 'ai_concept', uri: 'file:///docs/studio/a.jpg',
  createdAt: '2027-01-01T10:00:00.000Z', ...overrides,
});

test('approving locks exactly one design for the job', () => {
  const images = [img(), img({ id: 'i2', uri: 'file:///docs/studio/b.jpg' })];
  const after = applyApproval(images, 'i2', NOW);
  const approved = after.filter(isApprovedDesign);
  assert.equal(approved.length, 1);
  assert.equal(approved[0].id, 'i2');
  assert.equal(approved[0].category, 'approved_design');
  assert.equal(approved[0].approvedAt, NOW);
  assert.equal(resolveApprovedDesign(after).id, 'i2');
});

test('approving another design replaces the previous approval', () => {
  const images = [
    img({ category: 'approved_design', isApproved: true, approvedAt: '2027-01-01T11:00:00.000Z' }),
    img({ id: 'i2', uri: 'file:///docs/studio/b.jpg' }),
  ];
  const plan = planApproval(images, 'i2');
  assert.equal(plan.replaces, true);
  assert.equal(plan.previous.id, 'i1');
  assert.equal(plan.alreadyApproved, false);

  const after = applyApproval(images, 'i2', NOW);
  assert.equal(after.filter(isApprovedDesign).length, 1);
  const previous = after.find((i) => i.id === 'i1');
  assert.equal(previous.isApproved, false);
  assert.equal(previous.approvedAt, null);
  assert.equal(previous.category, 'ai_concept');
  // Both rows changed, so both belong in the outbox.
  assert.deepEqual(changedJobImages(images, after).map((i) => i.id).sort(), ['i1', 'i2']);
});

test('re-approving the approved design is a no-replace plan', () => {
  const images = [img({ category: 'approved_design', isApproved: true, approvedAt: NOW })];
  const plan = planApproval(images, 'i1');
  assert.equal(plan.alreadyApproved, true);
  assert.equal(plan.replaces, false);
});

test('unapprove clears the lock but keeps the picture on the job', () => {
  const images = [
    img({ category: 'approved_design', isApproved: true, approvedAt: NOW }),
    img({ id: 'i2', category: 'customer_photo' }),
  ];
  const after = applyUnapprove(images, 'i1', NOW);
  assert.equal(resolveApprovedDesign(after), undefined);
  assert.equal(after[0].category, 'ai_concept');
  assert.equal(after[0].isApproved, false);
  assert.equal(after.length, 2);
});

test('legacy approved_design rows resolve newest-first until normalized', () => {
  const images = [
    img({ id: 'old', category: 'approved_design', createdAt: '2026-12-30T10:00:00.000Z' }),
    img({ id: 'new', category: 'approved_design', createdAt: '2026-12-31T10:00:00.000Z' }),
    img({ id: 'plain' }),
  ];
  assert.equal(resolveApprovedDesign(images).id, 'new');
  // Approving the plain one normalizes every legacy row.
  const after = applyApproval(images, 'plain', NOW);
  assert.equal(after.filter((i) => i.category === 'approved_design').length, 1);
  assert.equal(resolveApprovedDesign(after).id, 'plain');
});

test('only design pictures can be approved; deleted rows never resolve', () => {
  assert.throws(() => applyApproval([img({ category: 'customer_photo' })], 'i1', NOW));
  assert.throws(() => applyApproval([img()], 'missing', NOW));
  const deleted = [img({ category: 'approved_design', isApproved: true, deletedAt: NOW })];
  assert.equal(resolveApprovedDesign(deleted), undefined);
});

test('gallery sorts the approved design first', () => {
  const images = [
    img({ id: 'newer', createdAt: '2027-01-01T12:00:00.000Z' }),
    img({ id: 'approved', category: 'approved_design', isApproved: true, approvedAt: NOW, createdAt: '2027-01-01T09:00:00.000Z' }),
  ];
  assert.deepEqual(sortJobImages(images).map((i) => i.id), ['approved', 'newer']);
});

test('approval persists through backup columns and db outbox writes', () => {
  assert.ok(TABLE_COLUMNS.job_images.includes('isApproved'));
  assert.ok(TABLE_COLUMNS.job_images.includes('approvedAt'));

  const native = readFileSync('src/utils/database.ts', 'utf8');
  assert.match(native, /ALTER TABLE job_images ADD COLUMN isApproved/);
  assert.match(native, /ALTER TABLE job_images ADD COLUMN approvedAt/);
  assert.match(native, /export async function setApprovedJobImage/);
  assert.match(native, /export async function clearApprovedJobImage/);
  assert.match(native, /appendOutboxForRow\(database, 'job_images', img\.id, 'update'\)/);

  const web = readFileSync('src/utils/database.web.ts', 'utf8');
  assert.match(web, /export async function setApprovedJobImage/);
  assert.match(web, /queue\(db, 'job_images', img\.id, 'update', img\)/);
});

test('approve, locked badge and share entry points exist in the UI', () => {
  const studio = readFileSync('src/screens/tailorstudio/TailorStudioScreen.tsx', 'utf8');
  assert.match(studio, /'Approve design'/);
  assert.match(studio, /Replace approved design\?/);
  assert.match(studio, /Remove approval/);
  assert.match(studio, /Approved — locked to this job/);

  const job = readFileSync('src/screens/jobs/JobDetailScreen.tsx', 'utf8');
  assert.match(job, /Locked for this job/);
  assert.match(job, /label: 'Approve design'/);
  assert.match(job, /Replace approved design\?/);
  assert.match(job, /Share approved design/);
});
