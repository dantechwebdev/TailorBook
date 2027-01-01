import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

// Navigation audit guard: nobody gets stranded. Every registered screen
// must offer a visible way back (back/close) or be a root with menu/tabs,
// and every navigate() target must be a registered screen.

const nav = readFileSync('src/navigation/AppNavigator.tsx', 'utf8');

function registeredScreens() {
  const names = new Set();
  for (const m of nav.matchAll(/\.Screen name="([A-Za-z]+)"/g)) names.add(m[1]);
  return names;
}

test('every navigate target is a registered screen', () => {
  const registered = registeredScreens();
  const files = [
    'src/screens/home/HomeScreen.tsx',
    'src/screens/customers/CustomerCreateScreen.tsx',
    'src/screens/customers/CustomerDetailScreen.tsx',
    'src/screens/customers/CustomerListScreen.tsx',
    'src/screens/jobs/JobDetailScreen.tsx',
    'src/screens/jobs/JobListScreen.tsx',
    'src/screens/schedule/ScheduleScreen.tsx',
    'src/screens/notifications/NotificationsScreen.tsx',
    'src/screens/scratchpad/ScratchPadScreen.tsx',
    'src/screens/settings/AccountScreen.tsx',
    'src/components/common/DrawerContent.tsx',
    'App.tsx',
  ];
  const offenders = [];
  for (const f of files) {
    const src = readFileSync(f, 'utf8');
    for (const m of src.matchAll(/navigate\('([A-Za-z]+)'/g)) {
      if (!registered.has(m[1])) offenders.push(`${f}: ${m[1]}`);
    }
  }
  assert.deepEqual(offenders, []);
});

test('deep screens have a visible back control', () => {
  const deep = {
    'src/screens/customers/CustomerCreateScreen.tsx': /goBack/,
    'src/screens/customers/CustomerDetailScreen.tsx': /goBack/,
    'src/screens/customers/CustomerEditScreen.tsx': /goBack/,
    'src/screens/jobs/JobDetailScreen.tsx': /goBack/,
    'src/screens/jobs/JobEditScreen.tsx': /goBack/,
    'src/screens/jobs/NewOrderFlow/index.tsx': /BackIcon/,
    'src/screens/measurements/MeasurementFormScreen.tsx': /goBack/,
    'src/screens/tailorstudio/TailorStudioScreen.tsx': /ScreenHeader[\s\S]*?onBack=/,
    'src/screens/scratchpad/ScratchPadScreen.tsx': /Close note/,
  };
  for (const [f, pattern] of Object.entries(deep)) {
    assert.match(readFileSync(f, 'utf8'), pattern, `${f} needs a visible way back`);
  }
});

test('drawer screens can return to the main tabs', () => {
  const drawerScreens = [
    'src/screens/financials/FinancialsScreen.tsx',
    'src/screens/scratchpad/ScratchPadScreen.tsx',
    'src/screens/settings/AccountScreen.tsx',
    'src/screens/settings/HelpScreen.tsx',
    'src/screens/settings/PrivacyScreen.tsx',
    'src/screens/tailorstudio/TailorStudioScreen.tsx',
  ];
  for (const f of drawerScreens) {
    assert.match(readFileSync(f, 'utf8'), /navigate\('MainTabs'\)/,
      `${f} must offer a way back to the tabs`);
  }
});

test('forms protect unsaved work; tab re-tap returns to root', () => {
  for (const f of [
    'src/screens/customers/CustomerCreateScreen.tsx',
    'src/screens/customers/CustomerEditScreen.tsx',
    'src/screens/jobs/JobEditScreen.tsx',
    'src/screens/measurements/MeasurementFormScreen.tsx',
    'src/screens/jobs/NewOrderFlow/index.tsx',
  ]) {
    assert.match(readFileSync(f, 'utf8'), /useUnsavedGuard/, `${f} needs unsaved guard`);
  }
  assert.match(nav, /roots\[tab\.name\]/, 'tab re-tap must return to root');
});

test('scratch reminder tap opens Scratch Pad; drawer shows real version', () => {
  const app = readFileSync('App.tsx', 'utf8');
  assert.match(app, /navigate\('ScratchPadScreen'\)/);
  const drawer = readFileSync('src/components/common/DrawerContent.tsx', 'utf8');
  assert.match(drawer, /Constants\.expoConfig\?\.version/);
  assert.doesNotMatch(drawer, /v1\.0\.2/);
  assert.ok(existsSync('src/navigation/useUnsavedGuard.ts'));
});

import { createRequire } from 'node:module';
const requireNav = createRequire(import.meta.url);
const { runSaveFirst } = requireNav('../test-dist/src/navigation/unsavedGuardLogic.js');

test('save-first leaves exactly once, only after a real save', async () => {
  let leaves = 0;
  const dispatch = () => { leaves += 1; };
  assert.equal(await runSaveFirst(async () => true, dispatch), true);
  assert.equal(leaves, 1);
  // Validation failure: stay on the form, no navigation at all.
  assert.equal(await runSaveFirst(async () => false, dispatch), false);
  assert.equal(leaves, 1);
  // Save error: stay, no navigation.
  assert.equal(await runSaveFirst(async () => { throw new Error('db'); }, dispatch), false);
  assert.equal(leaves, 1);
});

test('guard save handlers persist without navigating themselves', () => {
  for (const f of [
    'src/screens/customers/CustomerCreateScreen.tsx',
    'src/screens/customers/CustomerEditScreen.tsx',
    'src/screens/jobs/JobEditScreen.tsx',
    'src/screens/measurements/MeasurementFormScreen.tsx',
  ]) {
    const src = readFileSync(f, 'utf8');
    assert.match(src, /saveRef\.current\(true\)/, `${f} guard must save in stay mode`);
    assert.match(src, /handleSave = async \(stay = false\): Promise<boolean>/, f);
    assert.doesNotMatch(src, /await saveRef\.current\(\); return true/, f);
  }
  const guard = readFileSync('src/navigation/useUnsavedGuard.ts', 'utf8');
  assert.match(guard, /runSaveFirst\(/);
});

test('new-job pill never covers expanded job actions', () => {
  const jobs = readFileSync('src/screens/jobs/JobListScreen.tsx', 'utf8');
  assert.match(jobs, /\{!expandedId && \(\s*<FloatingPrimary label="New job"/);
  // Still reachable while expanded, via header options.
  assert.match(jobs, /\{ label: 'New job', icon: 'add-outline'/);
  assert.match(jobs, /Adjust delivery/);
});

test('drawer profile dropdown floats anchored, narrow, plain blocks', () => {
  const drawer = readFileSync('src/components/common/DrawerContent.tsx', 'utf8');
  assert.doesNotMatch(drawer, /accountAction/);
  assert.doesNotMatch(drawer, /OptionsSheet|profileSheetOpen/);
  assert.match(drawer, /onPress=\{\(\) => setProfileOpen\(\(open\) => !open\)\}/);
  assert.match(drawer, /accessibilityState=\{\{ expanded: profileOpen \}\}/);
  assert.match(drawer, /profileFlyout/);
  assert.match(drawer, /profileBackdrop[\s\S]*setProfileOpen\(false\)/);
  assert.match(drawer, /top: headerBottom \+ 4/);
  assert.match(drawer, /profileFlyout: \{[\s\S]*position: 'absolute'/);
  assert.match(drawer, /profileFlyout: \{[\s\S]*width: 168/);
  assert.doesNotMatch(drawer, /profileFlyout: \{[^}]*left:/);
  assert.match(drawer, /profileActionDivider/);
  assert.doesNotMatch(drawer, /profileActionHint|Already have an account/);
  assert.match(drawer, /outputRange: \['0deg', '90deg'\]/);
  assert.match(drawer, /label: 'Log in'[\s\S]*authMode: 'signIn'/);
  assert.match(drawer, /label: 'Create account'[\s\S]*authMode: 'create'/);
  assert.match(drawer, /label: 'Account'/);
  assert.match(drawer, /label: 'Log out'[\s\S]*destructive: true/);
  assert.match(drawer, /chevron-forward/);
});
