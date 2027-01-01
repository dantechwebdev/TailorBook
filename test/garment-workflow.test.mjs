import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  templateForGarment,
  mergeMeasurementData,
  medianPriceForGarment,
  suggestedPrices,
  defaultDeliveryDays,
  applyDraftPatch,
  attachableMeasurementId,
} from '../test-dist/src/utils/garmentLogic.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('every garment resolves to a template; custom names get generic', () => {
  assert.equal(templateForGarment('Gown'), 'womens_gown');
  assert.equal(templateForGarment('Kaftan'), 'kaftan');
  assert.equal(templateForGarment('Blouse'), 'blouse');
  assert.equal(templateForGarment('Skirt'), 'skirt');
  assert.equal(templateForGarment('Other'), 'custom');
  assert.equal(templateForGarment('Babariga'), 'custom');
});

test('switching template merges, never wipes typed values', () => {
  const merged = mergeMeasurementData({ chest: '42', waist: '' }, { chest: '40', hip: '44' });
  assert.deepEqual(merged, { chest: '42', hip: '44' });
});

test('price chips derive from tailor history for that garment', () => {
  const jobs = [
    { outfitType: 'Senator', price: 40000 },
    { outfitType: 'Senator', price: 50000 },
    { outfitType: 'Senator', price: 60000 },
    { outfitType: 'Trouser', price: 10000 },
  ];
  assert.equal(medianPriceForGarment(jobs, 'Senator'), 50000);
  assert.ok(suggestedPrices(jobs, 'Senator').includes(50000));
  assert.equal(medianPriceForGarment(jobs, 'Gown'), null);
  assert.ok(suggestedPrices(jobs, 'Gown').length >= 5);
});

test('delivery default scales with garment complexity', () => {
  assert.ok(defaultDeliveryDays('Trouser') < defaultDeliveryDays('Agbada'));
  assert.equal(defaultDeliveryDays('Senator'), 14);
});

test('Round Sleeve on top wears only, right after Sleeve Length', () => {
  const theme = read('src/constants/theme.ts');
  const fields = theme.slice(theme.indexOf('MEASUREMENT_FIELDS'), theme.indexOf('TEMPLATE_LABELS'));
  for (const t of ['mens_senator', 'suit', 'womens_gown', 'shirt', 'kaftan', 'blouse']) {
    const block = fields.slice(fields.indexOf(`${t}:`), fields.indexOf('],', fields.indexOf(`${t}:`)));
    assert.match(block, /sleeveLength[\s\S]*?'biceps', label: 'Round Sleeve'/, t);
  }
  for (const t of ['agbada', 'trouser', 'skirt']) {
    const block = fields.slice(fields.indexOf(`${t}:`), fields.indexOf('],', fields.indexOf(`${t}:`)));
    assert.doesNotMatch(block, /biceps/, t);
  }
});

test('workflow: measurements before photos, no fake AI, job terminology', () => {
  const flow = read('src/screens/jobs/NewOrderFlow/index.tsx');
  assert.match(flow, /'Customer', 'Garment', 'Measurements', 'Photos'/);
  const review = read('src/screens/jobs/NewOrderFlow/StepReview.tsx');
  assert.doesNotMatch(review, /AI Suggestion|Simulated/);
  assert.match(review, /Create job/);
  const measurements = read('src/screens/jobs/NewOrderFlow/StepMeasurements.tsx');
  assert.match(measurements, /templateForGarment\(draft\.outfitType\)/);
  assert.doesNotMatch(measurements, /setInlineData\(\{\}\)/);
});


test('Round Sleeve label everywhere, saved-data key preserved', () => {
  const theme = read('src/constants/theme.ts');
  assert.doesNotMatch(theme, /label: 'Biceps'/);
  assert.match(theme, /key: 'biceps', label: 'Round Sleeve'/);
});

const draftWith = (over = {}) => ({
  customer: { id: 'c1' }, isNewCustomer: false,
  newCustomerName: '', newCustomerPhone: '',
  outfitType: 'Senator', measurementId: 'm1',
  draftMeasurement: { template: 'mens_senator', data: { chest: '42' }, label: 'Senator' },
  style: 'plain', ...over,
});

test('changing customer mid-new-job clears attached measurements', () => {
  const next = applyDraftPatch(draftWith(), { customer: { id: 'c2' } });
  assert.equal(next.customer.id, 'c2');
  assert.equal(next.measurementId, '');
  assert.equal(next.draftMeasurement, null);
  // Switching to a brand-new customer clears too.
  const fresh = applyDraftPatch(draftWith(), {
    isNewCustomer: true, customer: null,
    newCustomerName: 'Ada', newCustomerPhone: '08031234567',
  });
  assert.equal(fresh.measurementId, '');
  assert.equal(fresh.draftMeasurement, null);
  // Retyping the new customer's identity after measuring clears.
  const renamed = applyDraftPatch(
    draftWith({ customer: null, isNewCustomer: true, newCustomerName: 'Ada', newCustomerPhone: '08031234567' }),
    { newCustomerName: 'Bola' },
  );
  assert.equal(renamed.draftMeasurement, null);
});

test('changing garment template clears; same customer/garment keeps', () => {
  const gown = applyDraftPatch(draftWith(), { outfitType: 'Gown' });
  assert.equal(gown.measurementId, '');
  assert.equal(gown.draftMeasurement, null);
  // Unrelated patch keeps the set.
  const styled = applyDraftPatch(draftWith(), { style: 'embroidery' });
  assert.equal(styled.measurementId, 'm1');
  assert.ok(styled.draftMeasurement);
  // Re-selecting the same customer keeps the set.
  const same = applyDraftPatch(draftWith(), { customer: { id: 'c1' } });
  assert.equal(same.measurementId, 'm1');
  // Renaming a custom garment (same template) keeps typed values.
  const custom = applyDraftPatch(
    draftWith({ outfitType: 'Babariga' }), { outfitType: 'Babariga Deluxe' });
  assert.ok(custom.draftMeasurement);
  // Explicit measurement patch in the same update wins.
  const explicit = applyDraftPatch(draftWith(), {
    customer: { id: 'c2' }, measurementId: 'm9', draftMeasurement: null,
  });
  assert.equal(explicit.measurementId, 'm9');
});

test('a saved set only attaches to its own customer at save time', () => {
  const sets = [{ id: 'm1', customerId: 'c1' }, { id: 'm2', customerId: 'c2' }];
  assert.equal(attachableMeasurementId('m1', 'c1', sets), 'm1');
  assert.equal(attachableMeasurementId('m1', 'c2', sets), undefined);
  assert.equal(attachableMeasurementId('gone', 'c1', sets), undefined);
  assert.equal(attachableMeasurementId('', 'c1', sets), undefined);
  assert.equal(attachableMeasurementId(undefined, 'c1', sets), undefined);
});

test('new-job flow routes every patch through the context reset', () => {
  const flow = read('src/screens/jobs/NewOrderFlow/index.tsx');
  assert.match(flow, /applyDraftPatch\(prev, patch\)/);
  const review = read('src/screens/jobs/NewOrderFlow/StepReview.tsx');
  assert.match(review, /attachableMeasurementId\(/);
});
