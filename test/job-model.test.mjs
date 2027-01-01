import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const m = require('../test-dist/src/utils/jobModel.js');

const job = (id, deliveryDate, status = 'Pending') => ({
  id, deliveryDate, status, customerName: `Cust${id} Test`, outfitType: 'Senator', createdAt: '2027-01-01T08:00:00.000Z',
});

test('legacy date-only delivery is 9am morning; exact time preserved', () => {
  assert.equal(m.parseDeliveryDateTime('2027-01-05').getHours(), 9);
  assert.equal(m.deliveryTimeChoiceOf('2027-01-05'), 'morning');
  const iso = m.composeDelivery('2027-01-05', 'evening');
  assert.equal(m.parseDeliveryDateTime(iso).getHours(), 17);
  assert.equal(m.deliveryTimeChoiceOf(iso), 'evening');
  assert.equal(m.parseDeliveryDateTime(m.composeDelivery('2027-01-05', 'exact', 11)).getHours(), 11);
});

test('THE status everywhere: Pending/Finished/Delivered only', () => {
  for (const s of ['Pending', 'Cutting', 'Sewing', 'Finishing']) assert.equal(m.jobDisplayState(s), 'Pending');
  assert.equal(m.jobDisplayState('Ready'), 'Finished');
  assert.equal(m.jobDisplayState('Delivered'), 'Delivered');
  assert.equal(m.isPendingJob('Sewing'), true);
  assert.equal(m.isPendingJob('Ready'), false);
});

test('digest shows top 3 by delivery datetime plus more count', () => {
  const jobs = [
    job('5', m.composeDelivery('2027-01-09', 'morning')),
    job('1', m.composeDelivery('2027-01-03', 'evening')),
    job('2', m.composeDelivery('2027-01-03', 'morning')),
    job('3', m.composeDelivery('2027-01-04', 'morning')),
    job('4', m.composeDelivery('2027-01-05', 'morning')),
    job('9', m.composeDelivery('2027-01-02', 'morning'), 'Delivered'),
  ];
  const d = m.digestLines(jobs, new Date(2027, 0, 1, 8));
  assert.equal(d.title, '5 jobs pending');
  assert.deepEqual(d.top.map((j) => j.id), ['2', '1', '3']);
  assert.equal(d.more, 2);
  assert.match(d.body, /\+2 more/);
});

test('boost resets next day', () => {
  const raw = JSON.stringify({
    a: { date: '2027-01-01', frequency: 'every_hour' },
    b: { date: '2026-12-31', frequency: 'every_30m' },
  });
  const active = m.activeBoosts(raw, new Date(2027, 0, 1, 10));
  assert.deepEqual(Object.keys(active), ['a']);
  assert.deepEqual(Object.keys(m.activeBoosts(raw, new Date(2027, 0, 2, 8))), []);
});

test('boost times stay today inside quiet hours', () => {
  const times = m.planBoostTimes('every_hour', new Date(2027, 0, 1, 18, 10), 21, 7);
  assert.ok(times.length >= 2);
  assert.ok(times.every((t) => t.getDate() === 1 && t.getHours() < 21));
});

test('daily alert off, pause, and non-working day exemption', () => {
  const fri = new Date(2027, 0, 1, 8); // Friday
  const sun = new Date(2027, 0, 3, 8); // Sunday
  const base = { enabled: true, pauseUntil: null, workDays: m.parseWorkDays(undefined) };
  assert.equal(m.dailyAlertAllowed(fri, base), true);
  assert.equal(m.dailyAlertAllowed(sun, base), false);
  assert.equal(m.dailyAlertAllowed(fri, { ...base, enabled: false }), false);
  assert.equal(m.dailyAlertAllowed(fri, { ...base, pauseUntil: '2027-01-02' }), false);
  assert.equal(m.dailyAlertAllowed(new Date(2027, 0, 4, 8), { ...base, pauseUntil: '2027-01-02' }), true);
  assert.equal(m.pauseUntilFromDays(3, fri), '2027-01-03');
});
