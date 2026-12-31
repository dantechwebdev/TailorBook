import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Card harmonization guard (Reginald, 2026-12-31): sibling cards must not
// differ in height because of text amount. These source-level assertions pin
// the mechanisms: shared CardLayout tokens, row stretch, fixed media aspect,
// reserved/clamped text slots, and action rows pinned to a shared baseline.

const read = (f) => readFileSync(f, 'utf8');

test('shared CardLayout tokens exist', () => {
  const theme = read('src/constants/theme.ts');
  assert.match(theme, /export const CardLayout = \{/);
  assert.match(theme, /mediaAspectRatio: 3 \/ 4/);
  assert.match(theme, /actionMinHeight: 48/);
});

test('compare cards: equal height, reserved text slots, pinned button', () => {
  const studio = read('src/screens/tailorstudio/TailorStudioScreen.tsx');
  assert.match(studio, /compareRow: \{[^}]*alignItems: 'stretch'/);
  assert.match(studio, /compareColumn: \{[^}]*flex: 1, alignSelf: 'stretch'/);
  assert.match(studio, /compareImage: \{[^}]*aspectRatio: CardLayout\.mediaAspectRatio/);
  assert.match(studio, /compareLabel: \{[^}]*minHeight: CardLayout\.titleLineHeight \* 2/);
  assert.match(studio, /compareSubLabel: \{[^}]*minHeight: CardLayout\.subtitleLineHeight/);
  assert.match(studio, /compareOpenBtn: \{[^}]*marginTop: 'auto'/);
  assert.match(studio, /styles\.compareLabel\} numberOfLines=\{2\}/);
  assert.match(studio, /styles\.compareSubLabel\} numberOfLines=\{1\}/);
});

test('sample grid + history rows harmonized; sample actions live in options', () => {
  const studio = read('src/screens/tailorstudio/TailorStudioScreen.tsx');
  assert.match(studio, /sampleTile: \{[^}]*aspectRatio: CardLayout\.mediaAspectRatio/);
  assert.doesNotMatch(studio, /actionGrid|actionBtn/);
  assert.match(studio, /sampleActions/);
  assert.match(studio, /historyRow: \{[^}]*minHeight: 76/);
  assert.match(studio, /chip: \{[^}]*minHeight: TouchTarget\.minimum/);
});

test('list cards reserve optional rows so heights stay equal', () => {
  const jobs = read('src/screens/jobs/JobListScreen.tsx');
  assert.match(jobs, /jobCard: \{[^}]*minHeight: 76/);
  assert.match(jobs, /styles\.jobName\} numberOfLines=\{1\}/);
  const customers = read('src/screens/customers/CustomerListScreen.tsx');
  assert.match(customers, /card: \{[^}]*minHeight: 88/);
  assert.match(customers, /slotHidden/);
  const scratch = read('src/screens/scratchpad/ScratchPadScreen.tsx');
  assert.match(scratch, /cardTitle: \{[^}]*minHeight: 44/);
  assert.match(scratch, /cardPreview: \{[^}]*minHeight: 40/);
  assert.match(scratch, /styles\.cardPreview\} numberOfLines=\{2\}/);
});

test('home stat/task/recent harmonized; no quick-link cards', () => {
  const home = read('src/screens/home/HomeScreen.tsx');
  assert.match(home, /snapshotRow: \{[^}]*alignItems: 'stretch'/);
  assert.match(home, /taskCard: \{[^}]*minHeight: 72/);
  assert.match(home, /recentCardInfo: \{[^}]*minHeight: 88/);
  assert.doesNotMatch(home, /quickBtn|quickLink/);
  assert.match(home, /styles\.taskLabel\} numberOfLines=\{1\}/);
});
