import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  planShareImage, needsPermanentCopy, isPermanentUri, isCacheUri,
  extensionForMimeType, extensionOfUri, mimeTypeForUri, utiForMimeType,
  shareFileName, buildShareCaption,
} = require('../test-dist/src/services/studio/shareLogic.js');

const DOCS = 'file:///data/user/0/app/files/';
const CACHE = 'file:///data/user/0/app/cache/';

// ─── path / mime planning ────────────────────────────────────────────────────

test('permanent studio picture is share-ready as-is', () => {
  const uri = `${DOCS}studio/abc123.jpg`;
  const plan = planShareImage(uri);
  assert.equal(plan.source, 'file');
  assert.equal(plan.extension, 'jpg');
  assert.equal(plan.mimeType, 'image/jpeg');
  assert.equal(plan.shareReadyFormat, true);
  assert.equal(needsPermanentCopy(uri, { documentDirectory: DOCS, cacheDirectory: CACHE }), false);
  assert.equal(isPermanentUri(uri, DOCS), true);
});

test('cache picture must be copied to permanent storage before sharing', () => {
  const uri = `${CACHE}ImagePicker/photo.PNG`;
  assert.equal(isCacheUri(uri, CACHE), true);
  assert.equal(needsPermanentCopy(uri, { documentDirectory: DOCS, cacheDirectory: CACHE }), true);
  assert.equal(planShareImage(uri).mimeType, 'image/png');
});

test('data, remote and content pictures need a permanent copy', () => {
  for (const uri of [
    'data:image/png;base64,iVBORw0KGgo=',
    'https://example.com/designs/sample.webp?size=large',
    'content://media/external/images/media/42',
  ]) {
    assert.equal(needsPermanentCopy(uri, { documentDirectory: DOCS, cacheDirectory: CACHE }), true, uri);
  }
  assert.equal(planShareImage('data:image/png;base64,AAAA').extension, 'png');
  assert.equal(planShareImage('https://example.com/a.webp?x=1').mimeType, 'image/webp');
  assert.equal(planShareImage('content://media/42').source, 'content');
});

test('odd formats are flagged for conversion, unknown input is unsupported', () => {
  assert.equal(planShareImage(`${DOCS}studio/photo.heic`).shareReadyFormat, false);
  assert.equal(planShareImage(`${DOCS}studio/photo.heic`).mimeType, 'image/heic');
  assert.equal(needsPermanentCopy(`${DOCS}studio/photo.heic`, { documentDirectory: DOCS }), true);
  assert.equal(planShareImage('').source, 'unsupported');
  assert.equal(planShareImage('not a picture').source, 'unsupported');
});

test('extension and mime helpers agree and ignore query strings', () => {
  assert.equal(extensionOfUri('file:///a/b/design.JPEG?ts=9#top'), 'jpeg');
  assert.equal(extensionOfUri('file:///a/b/design'), '');
  assert.equal(mimeTypeForUri('file:///a/b/design.png?ts=9'), 'image/png');
  assert.equal(mimeTypeForUri('data:image/webp;base64,AAAA'), 'image/webp');
  assert.equal(mimeTypeForUri('file:///a/b/design'), 'image/jpeg');
  assert.equal(extensionForMimeType('image/png'), 'png');
  assert.equal(extensionForMimeType('IMAGE/JPEG'), 'jpg');
  assert.equal(extensionForMimeType('image/tiff'), 'jpg');
  assert.equal(utiForMimeType('image/png'), 'public.png');
  assert.equal(utiForMimeType('image/jpeg'), 'public.jpeg');
  assert.equal(planShareImage('file:///a/design.jpeg').extension, 'jpg');
});

test('share file name names customer and garment, safely', () => {
  assert.equal(
    shareFileName({ customerName: 'Adaeze Okafor', outfitType: 'Gown', extension: 'png' }),
    'adaeze-gown-design.png'
  );
  assert.equal(
    shareFileName({ customerName: '  Chiamaka  ', outfitType: 'Aso-ebi / Lace!', extension: '.jpg' }),
    'chiamaka-aso-ebi-lace-design.jpg'
  );
  assert.equal(shareFileName({}), 'tailorbook-design.jpg');
  assert.equal(shareFileName({ extension: 'exe/../x' }), 'tailorbook-design.jpg');
});

// ─── caption ─────────────────────────────────────────────────────────────────

test('design caption is short, names customer and garment, stays honest', () => {
  const caption = buildShareCaption({
    customerName: 'Adaeze Okafor', outfitType: 'Gown', shopName: 'Ada Stitches',
  });
  assert.match(caption, /Hello Adaeze!/);
  assert.match(caption, /design sample for your Gown/);
  assert.match(caption, /AI-generated sample/);
  assert.match(caption, /Ada Stitches/);
  assert.ok(caption.length < 240, `caption is a text wall: ${caption.length} chars`);
  assert.doesNotMatch(caption, /Okafor/);
});

test('picture caption and empty caption stay plain', () => {
  assert.match(
    buildShareCaption({ customerName: 'Bola', outfitType: 'Senator', kind: 'picture' }),
    /Hello Bola! Here is a picture for your Senator job\./
  );
  assert.match(buildShareCaption(), /Hello! Here is a design sample for your outfit\./);
});

// ─── entry points and honest route (source checks) ───────────────────────────

const read = (path) => readFileSync(path, 'utf8');

test('share route attaches the file; no wa.me link pretends to', () => {
  const images = read('src/services/studio/studioImages.ts');
  assert.match(images, /Sharing\.shareAsync\(prepared\.uri/);
  assert.match(images, /mimeType: prepared\.mimeType/);
  assert.match(images, /prepareShareableImage/);
  assert.doesNotMatch(images, /wa\.me\//);
  const sheet = read('src/components/studio/ShareDesignSheet.tsx');
  assert.match(sheet, /Share picture/);
  assert.match(sheet, /Pick WhatsApp in the list — the picture is attached/);
  assert.match(sheet, /Save to gallery/);
  assert.doesNotMatch(sheet, /Share to WhatsApp/);
});

test('saved design and job-attached design both reach the share sheet', () => {
  const studio = read('src/screens/tailorstudio/TailorStudioScreen.tsx');
  assert.match(studio, /ShareDesignSheet/);
  assert.match(studio, /label: 'Share picture'/);
  // After approving/saving to a job the share is offered right there.
  assert.match(studio, /Saved to the job — offer the share right away/);
  const job = read('src/screens/jobs/JobDetailScreen.tsx');
  assert.match(job, /ShareDesignSheet/);
  assert.match(job, /Share design picture/);
  assert.match(job, /shareJobImage\(image\)/);
});
