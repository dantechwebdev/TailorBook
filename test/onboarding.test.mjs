import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';

const flow = readFileSync(
  new URL('../src/screens/onboarding/OnboardingFlow.tsx', import.meta.url),
  'utf8'
);
const art = readFileSync(
  new URL('../src/screens/onboarding/onboardingArt.tsx', import.meta.url),
  'utf8'
);

test('first run: welcome carousel, then local/account choice, then setup', () => {
  assert.match(flow, /type Stage = 'welcome' \| 'choice' \| 'setup' \| 'complete'/);
  assert.match(flow, /Welcome to TailorBook/);
  assert.match(flow, /Your workshop, organised/);
  assert.match(flow, /Describe it\. See it\. Sew it\./);
  assert.match(flow, /Never forget a customer\\'s job again\./);
  assert.match(flow, /How do you want to start\?/);
  assert.match(flow, /Continue on this phone/);
  assert.match(flow, /Create free account/);
  assert.match(flow, /I already have an account/);
  assert.match(flow, /Your shop is open,/);
});

test('one form per setup screen, in order, optional ones skippable', () => {
  assert.match(
    flow,
    /SETUP_STEPS: SetupStep\[\] = \['name', 'shop', 'phone', 'photo', 'currency', 'garments', 'workdays'\]/
  );
  assert.match(flow, /OPTIONAL_STEPS: SetupStep\[\] = \['shop', 'phone', 'photo'\]/);
  assert.match(flow, /Skip for now/);
  assert.match(flow, /What name should customers see\?/);
  assert.match(flow, /What is your shop called\?/);
  assert.match(flow, /Where can customers reach you\?/);
  assert.match(flow, /How do you price your work\?/);
  assert.match(flow, /What do you sew\?/);
  assert.match(flow, /When is your shop open\?/);
  // Only the name is required; garments/workdays keep their original guards.
  assert.match(flow, /tailorName\.trim\(\)\.length >= 2/);
  assert.match(flow, /selectedApparels\.length > 0/);
  assert.match(flow, /workDays\.length > 0/);
  // No keyboard pop over the welcome.
  assert.doesNotMatch(flow, /autoFocus/);
});

test('choice is honest, no dark patterns, account later reassured', () => {
  assert.match(flow, /Everything free while testing/);
  assert.match(flow, /Your records stay on this phone/);
  assert.match(flow, /A safe copy online/);
  assert.match(flow, /No card needed/);
  assert.match(flow, /You can create an account later anytime from Account/);
  assert.match(flow, /Skip introduction/);
  assert.match(flow, /Sign in with Google when you are ready/);
  assert.doesNotMatch(flow, /email works now/);
  assert.doesNotMatch(flow, /countdown|limited time|only today|hurry/i);
});

test('account choice opens the real auth sheet and lands in setup', () => {
  assert.match(flow, /<AuthSheet/);
  assert.match(flow, /onSignedIn=/);
  assert.match(flow, /setStage\('setup'\)/);
  assert.match(flow, /drainOutbox\(\)/);
});

test('saved settings are identical to the original setup', () => {
  for (const key of [
    'tailorName: tailorName.trim()',
    'shopName: shopName.trim()',
    'phone: phone.trim()',
    'workDays: JSON.stringify(workDays)',
    'defaultApparel: selectedApparels[0]',
    "onboardingComplete: '1'",
    'profilePhotoUri: profilePhotoUri',
    'currency,',
  ]) {
    assert.ok(flow.includes(key), `missing saved key: ${key}`);
  }
  // First garment picked stays the usual choice.
  assert.match(flow, /Usual choice: \$\{selectedApparels\[0\]\} \(picked first\)/);
});

test('every screen is a full-bleed design hero with scrim and craft art', () => {
  assert.match(flow, /HeroScrim/);
  assert.match(flow, /CraftOverlay/);
  assert.match(flow, /StitchProgress/);
  assert.match(art, /LinearGradient/);
  for (const kind of [
    'stitch',
    'studio',
    'tape',
    'nameplate',
    'signboard',
    'chat',
    'swatches',
    'coins',
    'rail',
    'calendar',
    'check',
  ]) {
    assert.ok(flow.includes(`craft: '${kind}'`) || flow.includes(`craft="${kind}"`), kind);
    assert.ok(art.includes(`'${kind}'`), `art kind ${kind}`);
  }
  // Hero entrance: slow scale settle; sheet springs up; reduced motion static.
  assert.match(flow, /outputRange: \[1\.06, 1\]/);
  assert.match(flow, /Motion\.spring/);
  assert.match(flow, /useReducedMotion/);
  assert.match(art, /useReducedMotion/);
});

test('hero images are own samples, compressed, no bloat', () => {
  const names = [...flow.matchAll(/assets\/onboarding\/(hero-[a-z-]+\.jpg)/g)].map((m) => m[1]);
  assert.ok(names.length >= 8, `expected 8+ heroes, got ${names.length}`);
  let total = 0;
  for (const name of new Set(names)) {
    const path = new URL(`../assets/onboarding/${name}`, import.meta.url);
    assert.ok(existsSync(path), name);
    const size = statSync(path).size;
    assert.ok(size < 120 * 1024, `${name} is ${size} bytes`);
    total += size;
  }
  assert.ok(total < 800 * 1024, `heroes total ${total} bytes`);
});

test('no technical terms or emoji in onboarding copy', () => {
  const banned = /\b(token|worker|api|server|url|json|database|endpoint|sqlite|pilot|credits?|sync|export|restore|backup|provider)\b/i;
  for (const source of [flow, art]) {
    const strings = [...source.matchAll(/'([^'\n]{3,})'|"([^"\n]{3,})"/g)]
      .map((m) => m[1] ?? m[2])
      .filter((s) => s.includes(' ') && !s.includes('://'));
    for (const s of strings) assert.ok(!banned.test(s), `technical term in: ${s}`);
    assert.ok(!/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(source), 'emoji found');
  }
});

const successMoment = readFileSync(
  new URL('../src/components/success/SuccessMoment.tsx', import.meta.url),
  'utf8'
);

test('flagship success moments use onboarding hero treatment, heroes reused', () => {
  assert.match(successMoment, /job_created: \{ eyebrow: 'Job booked'/);
  assert.match(successMoment, /ready_pickup: \{ eyebrow: 'Ready for pickup'/);
  assert.match(successMoment, /job_delivered: \{ eyebrow: 'Delivered'/);
  assert.match(successMoment, /HeroScrim/);
  assert.match(successMoment, /assets\/onboarding\/hero-/);
  assert.match(successMoment, /DeliveredArt playKey=\{payload\.seed\} onDark/);
  assert.match(successMoment, /StitchArt playKey=\{payload\.seed\} onDark/);
  // No new image assets for success moments: only onboarding heroes referenced.
  const heroes = successMoment.match(/require\('[^']+\.jpg'\)/g) ?? [];
  assert.ok(heroes.every((h) => h.includes('assets/onboarding/')));
});
