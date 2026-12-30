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
  assert.deepEqual(buildDateTrigger(date), { date, channelId: 'job-reminders' });
  assert.ok(isTailorBookIdentifier(reminderIdentifier('j', 'r')));
  assert.ok(isTailorBookIdentifier(scratchIdentifier('n')));
  assert.ok(!isTailorBookIdentifier('test:1'));
});
