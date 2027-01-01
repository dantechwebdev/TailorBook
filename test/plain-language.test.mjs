import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

// Reginald's rule: a tailor should never see a technical term in the app,
// and every icon is a real SVG drawing — no emoji, no icon fonts.
// Reachable UI only: auth/subscription/cloud legacy screens are not
// registered in navigation (free while testing, no paywall).

const UNREACHABLE = [
  'src/screens/auth/',
  'src/screens/settings/SubscriptionScreen.tsx',
  'src/screens/settings/SettingsScreen.tsx',
  'src/components/home/CloudStatusCard.tsx',
  'src/components/ai/',
];

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) out.push(...walk(path));
    else if (path.endsWith('.tsx')) out.push(path);
  }
  return out;
}

const uiFiles = [...walk('src/screens'), ...walk('src/components'), ...walk('src/navigation')]
  .filter((p) => !UNREACHABLE.some((u) => p.startsWith(u)));

// Words a tailor should never have to read, in visible copy only
// (string literals and JSX text — not identifiers or comments).
const BANNED = /\b(token|worker|api|server|url|json|database|endpoint|sqlite|pilot|credits?|sync|export|restore|backup|provider|exact alarm|notification channel)\b/i;

function visibleStrings(source) {
  const noComments = source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
  const strings = [];
  for (const match of noComments.matchAll(/'([^'\n]{2,})'|"([^"\n]{2,})"|`([^`]{2,})`/g)) {
    const value = (match[1] ?? match[2] ?? match[3] ?? '')
      .replace(/\$\{[^}]*\}/g, ' '); // interpolations are code, not copy
    if (value.includes('\n') || /[;{}]|=>|\bconst\b|\btype\b/.test(value)) continue;
    // Skip import paths, style values, route names and other code strings.
    if (/^[a-z0-9/_.\-]+$/i.test(value) && !value.includes(' ')) continue;
    if (value.includes('://') || value.startsWith('#')) continue;
    // SVG paint references (gradient fills) are code, not copy.
    if (/^url\(#[a-zA-Z0-9_-]+\)$/.test(value)) continue;
    strings.push(value);
  }
  for (const match of noComments.matchAll(/>([^<>{}]{2,})</g)) {
    const text = match[1].trim();
    if (!text || text.includes('\n') || /[;=]|=>/.test(text)) continue;
    strings.push(text);
  }
  return strings;
}

test('no technical terms in reachable user-visible copy', () => {
  const offenders = [];
  for (const file of uiFiles) {
    for (const text of visibleStrings(readFileSync(file, 'utf8'))) {
      if (BANNED.test(text)) offenders.push(`${file}: "${text.trim().slice(0, 90)}"`);
    }
  }
  assert.deepEqual(offenders, []);
});

test('no emoji icons in reachable UI', () => {
  const emoji = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
  const offenders = [];
  for (const file of uiFiles) {
    const source = readFileSync(file, 'utf8');
    // WhatsApp message bodies are message content, not UI icons.
    const lines = source.split('\n').filter((l) => !l.includes('lines.push') && !l.includes('Hello ${name}'));
    lines.forEach((line, i) => {
      if (emoji.test(line)) offenders.push(`${file}:${i + 1}: ${line.trim().slice(0, 90)}`);
    });
  }
  assert.deepEqual(offenders, []);
});

test('no icon-font icons in reachable UI — SVG only', () => {
  const offenders = uiFiles.filter((file) =>
    /@expo\/vector-icons|Ionicons|MaterialIcons|FontAwesome/.test(readFileSync(file, 'utf8'))
  );
  assert.deepEqual(offenders, []);
});

test('Studio has no setup screen or access-code entry', () => {
  const account = readFileSync('src/screens/settings/AccountScreen.tsx', 'utf8');
  const studio = readFileSync('src/screens/tailorstudio/TailorStudioScreen.tsx', 'utf8');
  assert.ok(!/StudioPilot|access code|Connect in Account/i.test(account + studio));
});

test('Studio is called AI Studio everywhere user-visible', () => {
  const offenders = [];
  for (const file of uiFiles) {
    const source = readFileSync(file, 'utf8');
    source.split('\n').forEach((line, i) => {
      // Comments/internal names are fine; quoted copy is user-visible.
      if (/['"`](Design Studio|Tailor Studio)['"`]/.test(line) ||
          /(Only|open|in) (Design Studio|Tailor Studio)/.test(line)) {
        offenders.push(`${file}:${i + 1}: ${line.trim()}`);
      }
    });
  }
  assert.deepEqual(offenders, []);
  const studio = readFileSync('src/screens/tailorstudio/TailorStudioScreen.tsx', 'utf8');
  assert.match(studio, /title="AI Studio"/);
});

test('THE job status everywhere is Pending/Finished/Delivered only', () => {
  const theme = readFileSync('src/constants/theme.ts', 'utf8');
  for (const stage of ['Cutting', 'Sewing', 'Finishing']) {
    assert.ok(!theme.includes(`label: '${stage}'`), `theme must not label a pill ${stage}`);
  }
  assert.ok(!theme.includes("label: 'Started'"), 'Started must never show');
  assert.ok(!theme.includes("label: 'Ready'"), 'Ready must never show as a status');
  assert.ok(theme.includes("label: 'Finished'"));
  const model = readFileSync('src/utils/jobModel.ts', 'utf8');
  assert.match(model, /JobDisplayState = 'Pending' \| 'Finished' \| 'Delivered'/);
  const detail = readFileSync('src/screens/jobs/JobDetailScreen.tsx', 'utf8');
  for (const label of ['Pending', 'Finished', 'Delivered']) assert.ok(detail.includes(`label: '${label}'`), `JobDetail state option ${label}`);
  const list = readFileSync('src/screens/jobs/JobListScreen.tsx', 'utf8');
  assert.ok(!list.includes('updateJobStatus'), 'Jobs list displays state only; JobDetail controls it');
  for (const file of uiFiles) {
    const src = readFileSync(file, 'utf8');
    assert.ok(!src.includes('>{job.status}<'), `${file} prints raw job.status`);
    assert.ok(!src.includes('· {mostUrgent.status}'), `${file} prints raw status`);
  }
});
