import assert from 'node:assert/strict';
import test from 'node:test';

import {
  FALLBACK_MODEL_ID,
  REFINER_MODEL_ID,
  bumpMetric,
  parseRefinedResponse,
  refineBrief,
} from '../src/refiner.js';

const NOW = new Date('2026-12-31T08:00:00.000Z');
const DAY = '2026-12-31';

function makeKv() {
  const store = new Map();
  return {
    store,
    async get(key) {
      return store.has(key) ? store.get(key).value : null;
    },
    async put(key, value, options) {
      store.set(key, { value, options });
    },
  };
}

// handler(model, payload, callIndex) -> Workers AI result (or throws/hangs)
function makeEnv(handler) {
  const calls = [];
  const kv = makeKv();
  const env = {
    STUDIO_KV: kv,
    AI: {
      async run(model, payload) {
        calls.push({ model, payload });
        return handler(model, payload, calls.length - 1);
      },
    },
  };
  return { env, kv, calls };
}

const validRefined = (overrides = {}) => ({
  construction:
    'Nigerian senator native two-piece: elongated tunic top to mid-thigh with a mandarin stand collar, concealed centre-front placket, side slits, embroidery down the chest, matching straight tapered trousers',
  fabric: 'plain matte senator material in deep green holding a clean crease',
  details: ['stone work beading at the chest', 'short sleeves ending above the elbow'],
  negatives: ['no notch or peak lapels', 'no shirt-and-tie'],
  plainSummary: 'Deep green senator up-and-down with chest embroidery.',
  ...overrides,
});

const senatorBrief = {
  outfitType: 'Senator',
  style: 'up-and-down, Chinese collar',
  fabric: 'senator material',
  colour: 'deep green',
  occasion: 'wedding',
  notes: 'stone work on the chest, complete set',
};

test('valid JSON path: primary model, cache store, metrics, fragment', async () => {
  const { env, kv, calls } = makeEnv(async () => ({
    response: JSON.stringify(validRefined()),
  }));

  const result = await refineBrief(env, { brief: senatorBrief }, { now: NOW });

  assert.equal(result.ok, true);
  assert.equal(result.cacheHit, false);
  assert.equal(result.modelUsed, REFINER_MODEL_ID);
  assert.equal(result.fallbackReason, undefined);
  assert.match(result.refined.construction, /senator native two-piece/);
  assert.match(result.promptFragment, /senator native two-piece/);
  assert.match(result.promptFragment, /Avoid: .*no notch or peak lapels/);
  assert.ok(result.promptFragment.length <= 900);

  assert.equal(calls.length, 1);
  assert.equal(calls[0].model, REFINER_MODEL_ID);
  assert.equal(calls[0].payload.max_tokens, 400);
  assert.equal(calls[0].payload.temperature, 0.2);
  assert.deepEqual(
    calls[0].payload.messages.map((m) => m.role),
    ['system', 'user'],
  );
  // Glossary fragments/negatives are handed to the LLM to preserve.
  assert.match(calls[0].payload.messages[1].content, /NOT a Western suit/);
  assert.match(calls[0].payload.messages[0].content, /Modern\/Western briefs/);

  const cacheEntries = [...kv.store.entries()].filter(([key]) =>
    /^[0-9a-f]{64}$/.test(key),
  );
  assert.equal(cacheEntries.length, 1);
  assert.equal(cacheEntries[0][1].options.expirationTtl, 7 * 24 * 60 * 60);
  assert.equal(
    JSON.parse(cacheEntries[0][1].value).plainSummary,
    validRefined().plainSummary,
  );
  assert.equal(kv.store.get(`metrics:${DAY}:refinements`).value, '1');
  assert.equal(kv.store.has(`metrics:${DAY}:fallbacks`), false);
});

test('code-fenced JSON (with think block) is parsed', async () => {
  const { env } = makeEnv(async () => ({
    response: `<think>reasoning here</think>\n\`\`\`json\n${JSON.stringify(validRefined())}\n\`\`\``,
  }));
  const result = await refineBrief(env, { brief: senatorBrief }, { now: NOW });
  assert.equal(result.ok, true);
  assert.equal(result.modelUsed, REFINER_MODEL_ID);
});

test('result.result.response shape is parsed', async () => {
  const { env } = makeEnv(async () => ({
    result: { response: JSON.stringify(validRefined()) },
  }));
  const result = await refineBrief(env, { brief: senatorBrief }, { now: NOW });
  assert.equal(result.ok, true);
});

test('invalid JSON on primary falls back to the fallback model once', async () => {
  const { env, kv, calls } = makeEnv(async (model) =>
    model === REFINER_MODEL_ID
      ? { response: 'Sorry, here is your outfit!' }
      : { response: JSON.stringify(validRefined()) },
  );

  const result = await refineBrief(env, { brief: senatorBrief }, { now: NOW });

  assert.equal(result.ok, true);
  assert.equal(result.modelUsed, FALLBACK_MODEL_ID);
  assert.equal(result.fallbackReason, 'invalid_model_output');
  assert.deepEqual(
    calls.map((call) => call.model),
    [REFINER_MODEL_ID, FALLBACK_MODEL_ID],
  );
  assert.equal(kv.store.get(`metrics:${DAY}:fallbacks`).value, '1');
  assert.equal(kv.store.get(`metrics:${DAY}:refinements`).value, '1');
});

test('primary timeout falls back; both timing out returns ok:false', async () => {
  const hang = () => new Promise(() => {});
  const first = makeEnv(async (model) =>
    model === REFINER_MODEL_ID
      ? hang()
      : { response: JSON.stringify(validRefined()) },
  );
  const recovered = await refineBrief(
    first.env,
    { brief: senatorBrief },
    { now: NOW, timeoutMs: 20 },
  );
  assert.equal(recovered.ok, true);
  assert.equal(recovered.modelUsed, FALLBACK_MODEL_ID);
  assert.equal(recovered.fallbackReason, 'timeout');

  const second = makeEnv(async () => hang());
  const failed = await refineBrief(
    second.env,
    { brief: senatorBrief },
    { now: NOW, timeoutMs: 20 },
  );
  assert.equal(failed.ok, false);
  assert.equal(failed.modelUsed, null);
  assert.equal(failed.fallbackReason, 'timeout');
  // Deterministic glossary fallback is still returned for the caller.
  assert.match(failed.promptFragment, /senator native two-piece/);
  assert.match(failed.promptFragment, /NOT a Western suit/);
});

test('cache hit skips the LLM and counts cache_hits', async () => {
  const { env, kv, calls } = makeEnv(async () => ({
    response: JSON.stringify(validRefined()),
  }));

  const first = await refineBrief(env, { brief: senatorBrief }, { now: NOW });
  assert.equal(first.cacheHit, false);
  assert.equal(calls.length, 1);

  // Same brief, different casing/spacing: normalization must still hit.
  const second = await refineBrief(
    env,
    {
      brief: { ...senatorBrief, colour: '  Deep   Green ', outfitType: 'senator' },
    },
    { now: NOW },
  );
  assert.equal(second.ok, true);
  assert.equal(second.cacheHit, true);
  assert.equal(second.modelUsed, null);
  assert.equal(calls.length, 1, 'LLM must not be called on a cache hit');
  assert.deepEqual(second.refined, first.refined);
  assert.equal(kv.store.get(`metrics:${DAY}:cache_hits`).value, '1');
  assert.equal(kv.store.get(`metrics:${DAY}:refinements`).value, '2');
});

test('validator re-adds senator glossary negatives the LLM dropped', async () => {
  const { env } = makeEnv(async () => ({
    response: JSON.stringify(validRefined({ negatives: [] })),
  }));
  const result = await refineBrief(env, { brief: senatorBrief }, { now: NOW });
  assert.equal(result.ok, true);
  assert.ok(
    result.refined.negatives.some((n) => /NOT a Western suit/.test(n)),
    `negatives: ${result.refined.negatives.join(' | ')}`,
  );
  assert.match(result.promptFragment, /no flap pockets/);
});

test('western exception strips Nigerian negatives/fragments the LLM invented', async () => {
  const { env } = makeEnv(async () => ({
    response: JSON.stringify({
      construction:
        'Western tailored two-piece suit with notch lapels over a dress shirt. Nigerian senator native tunic with mandarin collar.',
      fabric: 'ankara cotton',
      details: ['matching tapered trousers', 'agbada wide sleeves'],
      negatives: [
        'no lapels',
        'NOT a Western suit: no blazer',
        'no tie',
        'no wrinkles',
      ],
      plainSummary: 'Navy Western suit.',
    }),
  }));

  const result = await refineBrief(
    env,
    { brief: { outfitType: 'Suit', fabric: 'navy wool', colour: 'navy' } },
    { now: NOW },
  );

  assert.equal(result.ok, true);
  assert.doesNotMatch(result.refined.construction, /senator|mandarin/i);
  assert.match(result.refined.construction, /notch lapels/);
  assert.doesNotMatch(result.refined.fabric, /ankara/i);
  assert.deepEqual(result.refined.details, ['matching tapered trousers']);
  assert.deepEqual(result.refined.negatives, ['no wrinkles']);
  assert.doesNotMatch(result.promptFragment, /no lapels|NOT a Western suit/);
});

test('PII is scrubbed from the LLM prompt and from refined output', async () => {
  const { env, calls } = makeEnv(async () => ({
    response: JSON.stringify(
      validRefined({
        construction:
          'Senator tunic, call 0803 123 4567 or mail tailor@example.com for fitting',
        details: ['order 123456789 embroidery', 'stone work'],
        plainSummary: 'Senator outfit for +234 803 123 4567.',
      }),
    ),
  }));

  const result = await refineBrief(
    env,
    {
      brief: {
        ...senatorBrief,
        notes: 'customer phone 08031234567, email customer@example.com',
      },
    },
    { now: NOW },
  );

  assert.equal(result.ok, true);
  const userPrompt = calls[0].payload.messages[1].content;
  assert.doesNotMatch(userPrompt, /08031234567|customer@example\.com/);
  const everything = JSON.stringify(result.refined) + result.promptFragment;
  assert.doesNotMatch(everything, /0803|123456789|@example\.com|\+234/);
  assert.match(result.refined.construction, /Senator tunic/);
});

test('schema rejection: over-length / wrong types trigger fallback, then ok:false', async () => {
  // Unit-level schema checks.
  assert.equal(parseRefinedResponse({ response: 'not json' }), null);
  assert.equal(
    parseRefinedResponse({
      response: JSON.stringify(validRefined({ details: 'stone work' })),
    }),
    null,
  );
  assert.equal(
    parseRefinedResponse({
      response: JSON.stringify(validRefined({ construction: 'x'.repeat(601) })),
    }),
    null,
  );
  assert.equal(
    parseRefinedResponse({
      response: JSON.stringify(
        validRefined({ details: Array.from({ length: 9 }, (_, i) => `d${i}`) }),
      ),
    }),
    null,
  );
  assert.equal(
    parseRefinedResponse({
      response: JSON.stringify(validRefined({ plainSummary: 42 })),
    }),
    null,
  );

  // Primary schema-invalid, fallback valid.
  const { env, calls } = makeEnv(async (model) =>
    model === REFINER_MODEL_ID
      ? { response: JSON.stringify(validRefined({ construction: 'x'.repeat(601) })) }
      : { response: JSON.stringify(validRefined()) },
  );
  const recovered = await refineBrief(env, { brief: senatorBrief }, { now: NOW });
  assert.equal(recovered.ok, true);
  assert.equal(recovered.modelUsed, FALLBACK_MODEL_ID);
  assert.equal(calls.length, 2);

  // Both schema-invalid: ok:false, never throws.
  const both = makeEnv(async () => ({
    response: JSON.stringify({ construction: 123 }),
  }));
  const failed = await refineBrief(both.env, { brief: senatorBrief }, { now: NOW });
  assert.equal(failed.ok, false);
  assert.equal(failed.fallbackReason, 'invalid_model_output');
  assert.match(failed.promptFragment, /senator/);
});

test('sleeve contradiction resolves toward the edit instruction', async () => {
  const { env } = makeEnv(async () => ({
    response: JSON.stringify(
      validRefined({
        construction:
          'Senator tunic with long sleeves to the wrist and short sleeves',
        details: ['long sleeves', 'chest embroidery'],
        negatives: ['no short sleeves'],
      }),
    ),
  }));

  const result = await refineBrief(
    env,
    {
      brief: { ...senatorBrief, notes: 'long sleeves please' },
      editInstruction: 'change to short sleeves',
    },
    { now: NOW },
  );

  assert.equal(result.ok, true);
  assert.doesNotMatch(result.refined.construction, /long sleeves/i);
  assert.match(result.refined.construction, /short sleeves/i);
  assert.ok(result.refined.details.every((d) => !/long sleeves/i.test(d)));
  assert.ok(
    result.refined.negatives.every((n) => !/no short sleeves/i.test(n)),
  );
});

test('missing bindings degrade to ok:false without throwing', async () => {
  const result = await refineBrief({}, { brief: senatorBrief }, { now: NOW });
  assert.equal(result.ok, false);
  assert.equal(result.fallbackReason, 'ai_binding_missing');
  assert.equal(result.cacheHit, false);
  assert.match(result.promptFragment, /NOT a Western suit/);

  const empty = await refineBrief(null, null);
  assert.equal(empty.ok, false);
  assert.equal(typeof empty.promptFragment, 'string');
});

test('bumpMetric increments daily counters and ignores bad input', async () => {
  const kv = makeKv();
  const env = { STUDIO_KV: kv };
  await bumpMetric(env, 'refinements', NOW);
  await bumpMetric(env, 'refinements', NOW);
  await bumpMetric(env, 'cache_hits', NOW);
  assert.equal(kv.store.get(`metrics:${DAY}:refinements`).value, '2');
  assert.equal(kv.store.get(`metrics:${DAY}:cache_hits`).value, '1');

  await bumpMetric(env, 'not_a_metric', NOW);
  await bumpMetric({}, 'refinements', NOW);
  await bumpMetric(null, 'refinements', NOW);
  assert.equal(kv.store.has(`metrics:${DAY}:not_a_metric`), false);
});

test('hybrid ankara suit keeps ankara fabric through validator', async () => {
  const { env } = makeEnv(async () => ({
    response: JSON.stringify({
      construction: 'Modern double-breasted suit with peak lapels in ankara fabric.',
      fabric: 'ankara cotton',
      details: ['slim tapered trousers'],
      negatives: ['no wrinkles'],
      plainSummary: 'Double-breasted ankara suit.',
    }),
  }));
  const result = await refineBrief(env, {
    brief: { outfitType: 'Suit', fabric: 'ankara', notes: 'double-breasted' },
  }, { now: NOW });
  assert.equal(result.ok, true);
  assert.match(result.refined.fabric, /ankara/i);
  assert.match(result.refined.construction, /peak lapels/);
});

test('colour roles and placements survive refinement deterministically', async () => {
  const { placementFragments, colourRolesText } = await import('../src/refiner.js');
  assert.match(colourRolesText({main:'Deep green',accent:'Gold'}), /Deep green as the main colour/);
  assert.match(colourRolesText({main:'Deep green',accent:'Gold'}), /Gold as the accent colour/);
  const frags = placementFragments([
    {zone:'Front chest',motif:'Embroidery',intensity:'bold'},
    {zone:'Cuffs',motif:'Embroidery',intensity:'balanced'},
    {zone:'Back',motif:'Stone work',intensity:'subtle'},
    {zone:'Hem',motif:'Buttons',intensity:'bold'},
  ]);
  assert.equal(frags.length, 3);
  assert.match(frags[0], /bold embroidered design across the front chest/);
  assert.match(frags[1], /both cuffs/);
  const env = { AI: { run: async () => { throw new Error('down'); } } };
  const result = await refineBrief(env, { brief: { outfitType:'Senator', fabric:'ankara', colours:{main:'Deep green',accent:'Gold'}, placements:[{zone:'Front chest',motif:'Embroidery',intensity:'bold'}], entryMode:'job' } }, { now: NOW });
  assert.match(result.refined.details.join(' '), /front chest/);
  assert.match(result.refined.plainSummary, /Deep green main/);
});
