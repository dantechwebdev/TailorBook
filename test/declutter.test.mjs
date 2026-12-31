import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Declutter guard (Reginald, 2026-12-31): "Reclaim spaces and don't clutter
// everywhere with buttons. Hide them in options… make the app breathe but
// powerful." One primary action per screen; secondary actions behind the
// top-right ⋯ options sheet / long-press / collapsed sections; destructive
// actions never stand permanently on screen.

const read = (f) => readFileSync(f, 'utf8');

test('shared declutter kit + layout tokens exist', () => {
  const kit = read('src/components/common/OptionsMenu.tsx');
  for (const name of ['OptionsMenu', 'OptionsSheet', 'ScreenHeader', 'CollapsibleSection', 'PrimaryBar', 'FloatingPrimary']) {
    assert.match(kit, new RegExp(`export const ${name}`), `${name} must exist`);
  }
  assert.match(kit, /ellipsis-vertical/, 'options trigger is the SVG dots');
  assert.match(kit, /destructive/, 'destructive rows are styled apart');
  assert.match(kit, /accessibilityLabel/, 'icon-only trigger is labelled');
  const theme = read('src/constants/theme.ts');
  assert.match(theme, /export const ScreenLayout = \{/);
  assert.match(theme, /gutter: 20/);
  assert.match(theme, /sectionGap: 32/);
  assert.match(theme, /primaryMinHeight: 56/);
  assert.match(theme, /optionsRowMinHeight: 56/);
});

test('key screens use the shared anatomy (header / options / one primary)', () => {
  const screens = {
    'src/screens/home/HomeScreen.tsx': /OptionsMenu/,
    'src/screens/jobs/JobListScreen.tsx': /ScreenHeader|OptionsMenu/,
    'src/screens/jobs/JobDetailScreen.tsx': /ScreenHeader/,
    'src/screens/customers/CustomerListScreen.tsx': /ScreenHeader|OptionsMenu/,
    'src/screens/customers/CustomerDetailScreen.tsx': /ScreenHeader/,
    'src/screens/customers/CustomerCreateScreen.tsx': /ScreenHeader/,
    'src/screens/customers/CustomerEditScreen.tsx': /ScreenHeader/,
    'src/screens/jobs/JobEditScreen.tsx': /ScreenHeader/,
    'src/screens/jobs/NewOrderFlow/index.tsx': /OptionsMenu/,
    'src/screens/measurements/MeasurementFormScreen.tsx': /ScreenHeader/,
    'src/screens/tailorstudio/TailorStudioScreen.tsx': /ScreenHeader/,
    'src/screens/scratchpad/ScratchPadScreen.tsx': /ScreenHeader/,
    'src/screens/settings/AccountScreen.tsx': /ScreenHeader/,
    'src/screens/settings/HelpScreen.tsx': /ScreenHeader/,
    'src/screens/settings/PrivacyScreen.tsx': /ScreenHeader/,
    'src/screens/financials/FinancialsScreen.tsx': /ScreenHeader/,
    'src/screens/schedule/ScheduleScreen.tsx': /OptionsMenu/,
    'src/screens/notifications/NotificationsScreen.tsx': /OptionsMenu/,
  };
  for (const [file, pattern] of Object.entries(screens)) {
    assert.match(read(file), pattern, `${file} must use the declutter kit`);
  }
});

test('destructive actions live in options menus, not standing buttons', () => {
  const job = read('src/screens/jobs/JobDetailScreen.tsx');
  assert.match(job, /label: 'Delete job'[\s\S]*?destructive: true/);
  const customer = read('src/screens/customers/CustomerDetailScreen.tsx');
  assert.match(customer, /label: 'Delete customer'[\s\S]*?destructive: true/);
  const scratch = read('src/screens/scratchpad/ScratchPadScreen.tsx');
  assert.match(scratch, /label: 'Delete note'[\s\S]*?destructive: true/);
});

test('known clutter is gone: studio action grid, home quick links, account wall', () => {
  const studio = read('src/screens/tailorstudio/TailorStudioScreen.tsx');
  assert.doesNotMatch(studio, /actionGrid|ActionButton/);
  assert.match(studio, /Approve this sample|Share approved sample/);
  assert.match(studio, /onLongPress/, 'long-press is a shortcut to sample options');

  const home = read('src/screens/home/HomeScreen.tsx');
  assert.doesNotMatch(home, /quickBtn|quickLink/);
  assert.match(home, /onlyWhenNever/, 'backup prompt is contextual, not standing');

  const account = read('src/screens/settings/AccountScreen.tsx');
  assert.match(account, /CollapsibleSection/);
  assert.match(account, /title="Your records"/);
});

test('scratch pad editor toolbar overflows into More formatting', () => {
  const scratch = read('src/screens/scratchpad/ScratchPadScreen.tsx');
  assert.match(scratch, /More formatting/);
  assert.match(scratch, /OptionsSheet/);
});

test('studio brief is option rows + sheets, no standing chip walls', () => {
  const studio = read('src/screens/tailorstudio/TailorStudioScreen.tsx');
  assert.match(studio, /BriefOptionRow/, 'brief decisions are option rows');
  for (const sheet of ['outfit', 'style', 'fabric', 'colours', 'placement', 'occasion', 'photos', 'notes', 'fit']) {
    assert.match(studio, new RegExp(`setBriefSheet\\('${sheet}'\\)`), `${sheet} row opens its sheet`);
    assert.match(studio, new RegExp(`briefSheet === '${sheet}'`), `${sheet} sheet exists`);
  }
  assert.match(studio, /<PrimaryBar[\s\S]*?Make 4 samples/, 'one sticky primary');
  assert.match(studio, /Locked to the customer/, 'job fabric stays locked');
  assert.doesNotMatch(studio, /More detail/, 'no folded chip-wall section on the brief');
  assert.doesNotMatch(studio, /placementsOpen/, 'placement lives in its sheet, not inline');
  // Swatch names must never ellipsize ("Champagne gold" stays readable).
  assert.doesNotMatch(studio, /swatchText[^>]*numberOfLines=\{1\}/);
  assert.match(studio, /flexBasis:'47%'/, 'swatches get two readable columns');
  const sheet = read('src/components/common/BottomSheet.tsx');
  assert.match(sheet, /PanResponder/, 'sheets swipe to dismiss');
  assert.match(sheet, /onRequestClose=\{onClose\}/, 'sheets dismiss on back');
});
