import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  parseDeliveryDate,
  computeReminderDate,
  planDefaultReminders,
  adjustReminderTime,
  planOverdueDates,
  planReconcile,
  buildDateTrigger,
  reminderIdentifier,
  overdueIdentifier,
  scratchIdentifier,
  isTailorBookIdentifier,
  DEFAULT_REMINDER_MINUTES,
  DEFAULT_REMINDER_PREFS,
  planJobAlerts,
  applyQuietHours,
  parseReminderPrefs,
  parseJobReminderOverrides,
  alertIdentifier,
  groupAlertSlots,
  reminderFrequencyLabel,
  buildDailyActionCategory,
  dailyActionLabel,
  dailyActionIdentifier,
  jobIdFromDailyAction,
  dailyDigestIdentifier,
  staleDailyCategories,
  resolveNotificationTarget,
} = require('../test-dist/src/utils/notifications/reminderLogic.js');

const local = (y, m, d, h = 0, min = 0) => new Date(y, m - 1, d, h, min);

test('date-only delivery dates parse as local midnight, not UTC', () => {
  const d = parseDeliveryDate('2027-01-05');
  assert.equal(d.getFullYear(), 2027);
  assert.equal(d.getMonth(), 0);
  assert.equal(d.getDate(), 5);
  assert.equal(d.getHours(), 0);
});

test('default reminders are 7d/3d/1d/delivery-day at 8 AM local', () => {
  assert.deepEqual(DEFAULT_REMINDER_MINUTES, [7 * 24 * 60, 3 * 24 * 60, 24 * 60, 0]);
  const delivery = local(2027, 1, 20);
  assert.equal(computeReminderDate(delivery, 7 * 24 * 60).getTime(), local(2027, 1, 13, 8).getTime());
  assert.equal(computeReminderDate(delivery, 3 * 24 * 60).getTime(), local(2027, 1, 17, 8).getTime());
  assert.equal(computeReminderDate(delivery, 24 * 60).getTime(), local(2027, 1, 19, 8).getTime());
  assert.equal(computeReminderDate(delivery, 0).getTime(), local(2027, 1, 20, 8).getTime());
});

test('sub-day presets count back from delivery-day 8 AM, not midnight', () => {
  const delivery = local(2027, 1, 20);
  assert.equal(computeReminderDate(delivery, 30).getTime(), local(2027, 1, 20, 7, 30).getTime());
  assert.equal(computeReminderDate(delivery, 60).getTime(), local(2027, 1, 20, 7).getTime());
});

test('job created well ahead gets all four defaults, no catch-up', () => {
  const planned = planDefaultReminders(local(2027, 1, 20), local(2027, 1, 1, 10));
  assert.equal(planned.length, 4);
  assert.ok(planned.every((p) => !p.catchUp));
});

test('job due tomorrow created after 8 AM: one catch-up + delivery-day', () => {
  const now = local(2027, 1, 19, 10); // 1-day-before slot (today 8 AM) missed
  const planned = planDefaultReminders(local(2027, 1, 20), now);
  assert.equal(planned.length, 2);
  assert.equal(planned[0].catchUp, true);
  assert.equal(planned[0].minutesBefore, 24 * 60);
  assert.equal(planned[0].fireAt.getTime(), now.getTime() + 2 * 60 * 1000);
  assert.equal(planned[1].minutesBefore, 0);
  assert.equal(planned[1].fireAt.getTime(), local(2027, 1, 20, 8).getTime());
});

test('job due today after 8 AM gets a single catch-up, not four dead rows', () => {
  const now = local(2027, 1, 20, 15);
  const planned = planDefaultReminders(local(2027, 1, 20), now);
  assert.equal(planned.length, 1);
  assert.equal(planned[0].catchUp, true);
  assert.equal(planned[0].minutesBefore, 0);
});

test('delivery in the past plans no defaults (overdue reminder covers it)', () => {
  assert.deepEqual(planDefaultReminders(local(2027, 1, 10), local(2027, 1, 20, 10)), []);
});

test('adjustReminderTime: future stays, missed-but-delivery-ahead catches up, gone is null', () => {
  const now = local(2027, 1, 19, 10);
  assert.deepEqual(adjustReminderTime(local(2027, 1, 20, 8), local(2027, 1, 20), now), {
    fireAt: local(2027, 1, 20, 8),
    catchUp: false,
  });
  const caught = adjustReminderTime(local(2027, 1, 19, 8), local(2027, 1, 20), now);
  assert.equal(caught.catchUp, true);
  assert.equal(caught.fireAt.getTime(), now.getTime() + 120000);
  assert.equal(adjustReminderTime(local(2027, 1, 9, 8), local(2027, 1, 10), now), null);
});

test('overdue plan: daily 9 AM from day after delivery, future only', () => {
  const dates = planOverdueDates(local(2027, 1, 20), local(2027, 1, 18, 10));
  assert.equal(dates.length, 14);
  assert.equal(dates[0].getTime(), local(2027, 1, 21, 9).getTime());
  const alreadyOverdue = planOverdueDates(local(2027, 1, 10), local(2027, 1, 20, 10));
  assert.equal(alreadyOverdue[0].getTime(), local(2027, 1, 21, 9).getTime());
});

test('reconcile: missing scheduled, orphans cancelled, foreign untouched', () => {
  const fireAt = local(2027, 1, 20, 8);
  const desired = [
    { identifier: reminderIdentifier('j1', 'r1'), fireAt },
    { identifier: scratchIdentifier('n1'), fireAt },
  ];
  const scheduled = [
    { identifier: reminderIdentifier('j1', 'r1'), triggerDateMs: fireAt.getTime() },
    { identifier: reminderIdentifier('gone', 'r9'), triggerDateMs: fireAt.getTime() },
    { identifier: overdueIdentifier('gone', 0), triggerDateMs: fireAt.getTime() },
    { identifier: 'some-other-app:1', triggerDateMs: fireAt.getTime() },
    { identifier: 'test:123', triggerDateMs: fireAt.getTime() },
  ];
  const plan = planReconcile(desired, scheduled);
  assert.deepEqual(plan.toSchedule.map((d) => d.identifier), [scratchIdentifier('n1')]);
  assert.deepEqual(plan.alreadyScheduled, [reminderIdentifier('j1', 'r1')]);
  assert.deepEqual(plan.toCancel.sort(), [
    overdueIdentifier('gone', 0),
    reminderIdentifier('gone', 'r9'),
  ]);
});

test('reconcile: stale OS time reschedules; unknown trigger time is trusted', () => {
  const fireAt = local(2027, 1, 20, 8);
  const desired = [{ identifier: reminderIdentifier('j1', 'r1'), fireAt }];
  const stale = planReconcile(desired, [
    { identifier: reminderIdentifier('j1', 'r1'), triggerDateMs: local(2027, 1, 19, 8).getTime() },
  ]);
  assert.equal(stale.toSchedule.length, 1);
  const unknown = planReconcile(desired, [
    { identifier: reminderIdentifier('j1', 'r1'), triggerDateMs: null },
  ]);
  assert.deepEqual(unknown.alreadyScheduled, [reminderIdentifier('j1', 'r1')]);
});

test('trigger shape matches expo-notifications 0.28 and identifiers are owned', () => {
  const date = local(2027, 1, 20, 8);
  assert.deepEqual(buildDateTrigger(date), { date, channelId: 'job-alerts-v2' });
  assert.ok(isTailorBookIdentifier(reminderIdentifier('j', 'r')));
  assert.ok(isTailorBookIdentifier(scratchIdentifier('n')));
  assert.ok(!isTailorBookIdentifier('test:1'));
});


const prefs = { ...DEFAULT_REMINDER_PREFS };

test('frequency alerts: pending job daily morning start alerts', () => {
  const alerts = planJobAlerts({
    status: 'Pending', deliveryDate: local(2027, 1, 20), now: local(2027, 1, 10, 6), prefs,
  });
  assert.ok(alerts.length >= 10);
  assert.equal(alerts[0].fireAt.getTime(), local(2027, 1, 10, 8).getTime());
  assert.ok(alerts.every((a) => a.kind === 'start' || a.kind === 'overdue'));
  assert.ok(alerts.every((a) => a.fireAt.getHours() === 8 || a.fireAt.getHours() === 17));
});

test('frequency alerts: sewing = complete, ready/delivered = none, off = none', () => {
  const base = { deliveryDate: local(2027, 1, 20), now: local(2027, 1, 10, 6), prefs };
  assert.ok(planJobAlerts({ ...base, status: 'Sewing' }).every((a) => a.kind !== 'start'));
  assert.deepEqual(planJobAlerts({ ...base, status: 'Ready' }), []);
  assert.deepEqual(planJobAlerts({ ...base, status: 'Delivered' }), []);
  assert.deepEqual(planJobAlerts({ ...base, status: 'Pending', override: 'off' }), []);
});

test('frequency alerts: every-3-days cadence, twice-daily slots, override wins', () => {
  const base = { status: 'Pending', deliveryDate: local(2027, 2, 20), now: local(2027, 1, 10, 6) };
  const lazy = planJobAlerts({ ...base, prefs: { ...prefs, frequency: 'every_3_days' } });
  const days = lazy.map((a) => a.fireAt.getDate());
  assert.deepEqual(days.slice(0, 4), [10, 13, 16, 19]);
  const twice = planJobAlerts({ ...base, prefs, override: 'twice_daily' });
  assert.equal(twice[0].fireAt.getHours(), 8);
  assert.equal(twice[1].fireAt.getHours(), 17);
});

test('frequency alerts: escalation near delivery and overdue', () => {
  // Weekly cadence still steps up to daily within 3 days, twice on eve/day.
  const alerts = planJobAlerts({
    status: 'Cutting', deliveryDate: local(2027, 1, 13), now: local(2027, 1, 10, 6),
    prefs: { ...prefs, frequency: 'weekly' },
  });
  const byDay = {};
  for (const a of alerts) byDay[a.fireAt.getDate()] = (byDay[a.fireAt.getDate()] ?? 0) + 1;
  assert.equal(byDay[11], 1);
  assert.equal(byDay[12], 2);
  assert.equal(byDay[13], 2);
  const overdue = planJobAlerts({
    status: 'Sewing', deliveryDate: local(2027, 1, 9), now: local(2027, 1, 10, 6), prefs,
  });
  assert.ok(overdue.length > 0 && overdue.every((a) => a.kind === 'overdue'));
});

test('quiet hours move alerts to morning; prefs/overrides parse safely', () => {
  assert.equal(applyQuietHours(local(2027, 1, 10, 22), prefs).getTime(), local(2027, 1, 11, 7).getTime());
  assert.equal(applyQuietHours(local(2027, 1, 10, 5), prefs).getTime(), local(2027, 1, 10, 7).getTime());
  assert.equal(applyQuietHours(local(2027, 1, 10, 8), prefs).getTime(), local(2027, 1, 10, 8).getTime());
  assert.equal(parseReminderPrefs({ reminderFrequency: 'bogus' }).frequency, 'daily_morning');
  assert.equal(parseReminderPrefs({ reminderFrequency: 'weekly' }).frequency, 'weekly');
  assert.deepEqual(parseJobReminderOverrides('{"j1":"twice_daily","j2":"nope"}'), { j1: 'twice_daily' });
  assert.deepEqual(parseJobReminderOverrides('not json'), {});
  assert.match(alertIdentifier('j1', local(2027, 1, 10, 8)), /^job:j1:alert:2027-01-10-08$/);
});


test('interval alerts: every 3 hours through working day, quiet hours respected', () => {
  const alerts = planJobAlerts({
    status: 'Pending', deliveryDate: local(2027, 1, 20), now: local(2027, 1, 10, 6),
    prefs: { ...prefs, frequency: 'every_3_hours' },
  });
  const today = alerts.filter((a) => a.fireAt.getDate() === 10).map((a) => a.fireAt.getHours());
  assert.deepEqual(today, [8, 11, 14, 17, 20]);
  assert.ok(alerts.every((a) => a.fireAt.getHours() < 21 && a.fireAt.getHours() >= 7));
});

test('interval alerts: per-job every-30m override tightens near delivery, stops when ready', () => {
  const alerts = planJobAlerts({
    status: 'Pending', deliveryDate: local(2027, 1, 11), now: local(2027, 1, 10, 6),
    prefs, override: 'every_30m',
  });
  assert.ok(alerts.length > 10);
  assert.equal(alerts[1].fireAt.getTime() - alerts[0].fireAt.getTime(), 30 * 60000);
  assert.deepEqual(planJobAlerts({
    status: 'Ready', deliveryDate: local(2027, 1, 11), now: local(2027, 1, 10, 6),
    prefs, override: 'every_30m',
  }), []);
});


test('grouped alerts: same-window jobs share one alert, lone job stays direct', () => {
  const at = (h, m) => ({ fireAt: local(2027, 1, 10, h, m) });
  const groups = groupAlertSlots([at(8, 0), at(8, 0), at(8, 20), at(11, 0), at(17, 0)]);
  assert.deepEqual(groups.map((g) => g.entries.length), [3, 1, 1]);
  assert.equal(groups[0].fireAt.getTime(), local(2027, 1, 10, 8).getTime());
  // Window edge: exactly 30 minutes later starts a new group.
  assert.deepEqual(groupAlertSlots([at(8, 0), at(8, 30)]).map((g) => g.entries.length), [1, 1]);
  assert.deepEqual(groupAlertSlots([]), []);
});

test('rhythm labels speak plainly, including custom gaps', () => {
  assert.equal(reminderFrequencyLabel('every_30m'), 'Every 30 minutes');
  assert.equal(reminderFrequencyLabel('daily_morning'), 'Every morning');
  assert.equal(reminderFrequencyLabel('every_120m'), 'Every 2 hours');
  assert.equal(reminderFrequencyLabel('every_2880m'), 'Every 2 days');
  assert.equal(reminderFrequencyLabel('off'), 'Off');
});

// ─── Daily alert action buttons ─────────────────────────────────────────────

const TOP3 = [
  { id: '0192f3a0-1111-7000-8000-000000000001', customerName: 'Adaeze Okafor', outfitType: 'Agbada' },
  { id: '0192f3a0-2222-7000-8000-000000000002', customerName: 'Bello Musa', outfitType: 'Senator suit' },
  { id: '0192f3a0-3333-7000-8000-000000000003', customerName: 'Chiamaka Eze', outfitType: 'Iro and buba (lace)' },
  { id: '0192f3a0-4444-7000-8000-000000000004', customerName: 'Damilola Ade', outfitType: 'Kaftan' },
];
const DEFAULT_ACTION = 'expo.modules.notifications.actions.DEFAULT';

test('daily category: top 3 only, plain first-name/garment labels, safe id', () => {
  const cat = buildDailyActionCategory(TOP3);
  assert.equal(cat.actions.length, 3);
  assert.deepEqual(cat.topJobIds, TOP3.slice(0, 3).map((j) => j.id));
  assert.deepEqual(cat.actions.map((a) => a.buttonTitle), [
    'Adaeze · Agbada',
    'Bello · Senator suit',
    'Chiamaka · Iro and buba',
  ]);
  assert.ok(cat.actions.every((a) => a.options.opensAppToForeground === true));
  // expo-notifications warns ':'/'-' in a category id breaks categories.
  assert.ok(!/[:-]/.test(cat.categoryId));
  assert.ok(cat.categoryId.startsWith('tailorbookDaily'));
  assert.equal(buildDailyActionCategory([]), null);
  // Duplicate ids never produce duplicate buttons.
  assert.equal(buildDailyActionCategory([TOP3[0], TOP3[0]]).actions.length, 1);
});

test('daily labels stay button-sized for long names and garments', () => {
  assert.equal(dailyActionLabel('  ', ''), 'Job');
  assert.equal(dailyActionLabel('Ada', 'Traditional wedding agbada three piece'), 'Ada · Traditional');
  const long = dailyActionLabel('Oluwaseunmilayo Johnson', 'Agbada');
  assert.ok(long.length <= 27, long);
});

test('category name is dynamic: same top jobs same name, changed jobs new name', () => {
  const a = buildDailyActionCategory(TOP3);
  assert.equal(buildDailyActionCategory(TOP3.slice(0, 3)).categoryId, a.categoryId);
  const swapped = buildDailyActionCategory([TOP3[3], TOP3[1], TOP3[2]]);
  assert.notEqual(swapped.categoryId, a.categoryId);
  const renamed = buildDailyActionCategory([{ ...TOP3[0], outfitType: 'Kaftan' }, TOP3[1], TOP3[2]]);
  assert.notEqual(renamed.categoryId, a.categoryId);
});

test('action identifier round-trips any job id', () => {
  for (const id of [TOP3[0].id, 'job_1', 'a/b c:d', 'ünïcode-✓']) {
    assert.equal(jobIdFromDailyAction(dailyActionIdentifier(id)), id);
  }
  assert.equal(jobIdFromDailyAction(DEFAULT_ACTION), null);
  assert.equal(jobIdFromDailyAction('openJob_'), null);
  assert.equal(jobIdFromDailyAction(undefined), null);
  assert.equal(jobIdFromDailyAction('openJob_%zz'), null);
});

test('digest identifier changes with top jobs or pending count, stable otherwise', () => {
  const cat = buildDailyActionCategory(TOP3);
  const id = dailyDigestIdentifier('2027-01-10', cat, 5);
  assert.equal(dailyDigestIdentifier('2027-01-10', buildDailyActionCategory(TOP3), 5), id);
  assert.notEqual(dailyDigestIdentifier('2027-01-10', cat, 6), id);
  assert.notEqual(dailyDigestIdentifier('2027-01-11', cat, 5), id);
  assert.ok(isTailorBookIdentifier(id));
});

test('stale category cleanup keeps wanted + still-scheduled, ignores others', () => {
  const stale = staleDailyCategories(
    ['tailorbookDailyOld', 'tailorbookDailyKeep', 'tailorbookDailyScheduled', 'someoneElses'],
    ['tailorbookDailyKeep', 'tailorbookDailyScheduled']
  );
  assert.deepEqual(stale, ['tailorbookDailyOld']);
});

test('tap mapping: action button opens its job, body tap opens Jobs', () => {
  const data = { type: 'job_group', jobIds: TOP3.map((j) => j.id), topJobIds: TOP3.slice(0, 3).map((j) => j.id) };
  const cat = buildDailyActionCategory(TOP3);
  // Each button → Jobs with exactly that job expanded (App: expandJobId).
  cat.actions.forEach((action, i) => {
    assert.deepEqual(
      resolveNotificationTarget(data, action.identifier, DEFAULT_ACTION),
      { kind: 'job', jobId: TOP3[i].id }
    );
  });
  // Body tap → Jobs plain.
  assert.deepEqual(resolveNotificationTarget(data, DEFAULT_ACTION, DEFAULT_ACTION), { kind: 'jobs' });
  // Older build with no action id → same body behaviour.
  assert.deepEqual(resolveNotificationTarget(data, undefined, DEFAULT_ACTION), { kind: 'jobs' });
  // Unknown action (e.g. dismiss) → nowhere.
  assert.equal(resolveNotificationTarget(data, 'expo.modules.notifications.actions.DISMISS', DEFAULT_ACTION), null);
});

test('tap mapping: boosted single-job alert still opens that job', () => {
  const boost = { jobId: TOP3[1].id, type: 'job_alert' };
  assert.deepEqual(
    resolveNotificationTarget(boost, DEFAULT_ACTION, DEFAULT_ACTION),
    { kind: 'job', jobId: TOP3[1].id }
  );
  assert.deepEqual(
    resolveNotificationTarget({ noteId: 'n1', type: 'scratch' }, DEFAULT_ACTION, DEFAULT_ACTION),
    { kind: 'note', noteId: 'n1' }
  );
  assert.equal(resolveNotificationTarget({ type: 'test' }, DEFAULT_ACTION, DEFAULT_ACTION), null);
  assert.equal(resolveNotificationTarget(null, DEFAULT_ACTION, DEFAULT_ACTION), null);
});
