import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { normalizeAppearance, resolveIsDark, mergeSettings } from '../test-dist/src/utils/themeLogic.js';

test('explicit selection always wins over OS scheme', () => {
  assert.equal(resolveIsDark('light', 'dark'), false);
  assert.equal(resolveIsDark('light', 'light'), false);
  assert.equal(resolveIsDark('dark', 'light'), true);
  assert.equal(resolveIsDark('dark', 'dark'), true);
});

test('system follows OS live, defaults light when OS unknown', () => {
  assert.equal(resolveIsDark('system', 'dark'), true);
  assert.equal(resolveIsDark('system', 'light'), false);
  assert.equal(resolveIsDark('system', null), false);
  assert.equal(resolveIsDark(undefined, 'dark'), true);
  assert.equal(normalizeAppearance('bogus'), 'system');
  assert.equal(normalizeAppearance('dark'), 'dark');
});

test('partial settings updates never drop appearance or other keys', () => {
  const current = { appearance: 'dark', notificationsEnabled: '1', currency: '₦', tailorName: 'T' };
  assert.deepEqual(mergeSettings(current, { currency: '$' }),
    { appearance: 'dark', notificationsEnabled: '1', currency: '$', tailorName: 'T' });
  assert.deepEqual(mergeSettings(current, { appearance: undefined }), current);
  assert.equal(mergeSettings(current, { appearance: 'light' }).appearance, 'light');
});

test('settings persistence reads back every stored key', () => {
  for (const f of ['src/utils/database.ts', 'src/utils/database.web.ts']) {
    const src = readFileSync(f, 'utf8');
    assert.match(src, /\.\.\.DEFAULT_SETTINGS, \.\.\.(map|s)/, `${f} must spread all stored settings`);
  }
});

// Reachable-screen guard: no hardcoded hex/rgba outside palette definitions
// and explicitly unreachable legacy screens (auth/AI/subscription/orphans,
// hidden in offline v1) plus the fixed-brand splash in App.tsx.
const ALLOW = [
  'src/constants/theme.ts',
  'src/components/ai/FloatingAssistant.tsx',
  'src/screens/auth/',
  'src/screens/tailorstudio/',
  'src/screens/settings/SubscriptionScreen.tsx',
  'src/screens/jobs/JobCreateScreen.tsx',
  'src/utils/notifications/scheduler.ts', // Android channel light color (brand)
  'App.tsx', // fixed brand splash, deliberately unthemed
  'src/services/scratch/richText.ts', // PDF print stylesheet — paper is always white
  'src/services/scratch/templates.ts', // branded PDF print stylesheet
  'src/services/studio/studioLogic.ts', // colour swatch palette data (the colours themselves)
];
function walk(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}
test('no hardcoded colors in reachable screens/components', () => {
  const offenders = [];
  for (const f of [...walk('src'), 'App.tsx']) {
    if (!/\.(ts|tsx)$/.test(f)) continue;
    if (ALLOW.some((a) => f.startsWith(a))) continue;
    const src = readFileSync(f, 'utf8');
    src.split('\n').forEach((line, i) => {
      if (/#[0-9A-Fa-f]{3,8}\b|rgba\(/.test(line)) offenders.push(`${f}:${i + 1}: ${line.trim()}`);
    });
  }
  assert.deepEqual(offenders, []);
});
