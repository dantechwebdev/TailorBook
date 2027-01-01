import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { computeBalance, computeCollected, sumJobMoney } = require('../test-dist/src/utils/money.js');
const {
  JOB_STATUSES, isJobStatus, nextStatus, isTerminalStatus, statusProgress,
} = require('../test-dist/src/utils/jobStatus.js');

test('balance is price minus deposit', () => {
  assert.equal(computeBalance(50000, 20000), 30000);
  assert.equal(computeBalance(50000, 50000), 0);
  assert.equal(computeBalance(50000, 0), 50000);
});

test('overpayment clamps balance to zero, never negative debt', () => {
  assert.equal(computeBalance(50000, 65000), 0);
});

test('balance handles kobo decimals and junk input', () => {
  assert.equal(computeBalance(100.1, 0.2), 99.9);
  assert.equal(computeBalance(NaN, 100), 0);
  assert.equal(computeBalance(100, NaN), 100);
});

test('collected is price minus balance, clamped', () => {
  assert.equal(computeCollected(50000, 30000), 20000);
  assert.equal(computeCollected(50000, 0), 50000);
  assert.equal(computeCollected(50000, 60000), 0);
});

test('sumJobMoney totals a job list', () => {
  const totals = sumJobMoney([
    { price: 50000, balance: 30000 },
    { price: 20000, balance: 0 },
    { price: 10000, balance: 10000 },
  ]);
  assert.deepEqual(totals, { totalValue: 80000, collected: 40000, outstanding: 40000 });
  assert.deepEqual(sumJobMoney([]), { totalValue: 0, collected: 0, outstanding: 0 });
});

test('status pipeline order is Pending to Delivered', () => {
  assert.deepEqual([...JOB_STATUSES], ['Pending', 'Cutting', 'Sewing', 'Finishing', 'Ready', 'Delivered']);
  assert.equal(nextStatus('Pending'), 'Cutting');
  assert.equal(nextStatus('Ready'), 'Delivered');
  assert.equal(nextStatus('Delivered'), null);
  assert.equal(nextStatus('Bogus'), null);
});

test('status validation and progress', () => {
  assert.equal(isJobStatus('Sewing'), true);
  assert.equal(isJobStatus('Cancelled'), false);
  assert.equal(isJobStatus(42), false);
  assert.equal(isTerminalStatus('Delivered'), true);
  assert.equal(isTerminalStatus('Ready'), false);
  assert.equal(statusProgress('Pending'), 0);
  assert.equal(statusProgress('Delivered'), 1);
  assert.ok(statusProgress('Sewing') > 0 && statusProgress('Sewing') < 1);
});

const { formatMoney, parseMoneyAmount } = require('../test-dist/src/utils/money.js');

test('formatMoney honours the chosen currency everywhere', () => {
  assert.equal(formatMoney(12500), '₦12,500');
  assert.equal(formatMoney(12500, '₦'), '₦12,500');
  assert.equal(formatMoney(12500, '$'), '$12,500');
  assert.equal(formatMoney(12500, 'GH₵'), 'GH₵12,500');
  assert.equal(formatMoney(12500, 'KSh'), 'KSh 12,500');
  assert.equal(formatMoney(0, '£'), '£0');
  assert.equal(formatMoney(-5000, '€'), '-€5,000');
  assert.equal(formatMoney(12500.5, '$'), '$12,500.5');
  assert.equal(formatMoney(NaN, '$'), '$0');
  assert.equal(formatMoney(100, ''), '₦100');
});

test('parseMoneyAmount tolerates any currency symbol', () => {
  assert.equal(parseMoneyAmount('₦45,000'), 45000);
  assert.equal(parseMoneyAmount('$1,250.50'), 1250.5);
  assert.equal(parseMoneyAmount('KSh 9000'), 9000);
  assert.equal(parseMoneyAmount(''), 0);
  assert.equal(parseMoneyAmount('abc'), 0);
});
