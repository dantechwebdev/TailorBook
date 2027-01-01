import assert from 'node:assert/strict';
import test from 'node:test';

import worker, {
  MODEL_ID,
  buildPrompt,
  parsePilotTokens,
  timingSafeEqual,
  usageKeys,
} from '../src/index.js';

const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4,
]);
const PNG_B64 = PNG_BYTES.toString('base64');

class MockKV {
  constructor() {
    this.store = new Map();
    this.putOptions = new Map();
  }

  async get(key) {
    return this.store.has(key) ? this.store.get(key) : null;
  }

  async put(key, value, options) {
    this.store.set(key, value);
    this.putOptions.set(key, options);
  }
}

// Mock Workers AI. Records each call, including the serialized multipart
// body text, so tests can assert on the fields actually sent.
// `behaviour(callIndex)` may return a result or throw.
function mockAI(behaviour) {
  const calls = [];
  return {
    calls,
    async run(model, input) {
      const bodyText = await new Response(input.multipart.body).text();
      const call = {
        model,
        contentType: input.multipart.contentType,
        bodyText,
      };
      calls.push(call);
      if (behaviour) return behaviour(calls.length - 1, call);
      return { image: PNG_B64 };
    },
  };
}

function makeEnv({ ai = mockAI(), kv = new MockKV() } = {}) {
  return {
    AI: ai,
    STUDIO_KV: kv,
    PILOT_TOKENS: 'token-for-reginald:reginald,token-for-ada:ada-tailor',
  };
}

function request(path, { method = 'GET', token, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  return new Request(`https://tailorbook-studio.example${path}`, {
    method,
    headers,
    body:
      body === undefined
        ? undefined
        : typeof body === 'string'
          ? body
          : JSON.stringify(body),
  });
}

const BRIEF = {
  outfitType: 'agbada',
  style: 'modern embroidered',
  fabric: 'aso-oke',
  colour: 'deep green and gold',
  occasion: 'wedding',
  styleMode: 'premium',
  fitLanguage: 'flowing, wide sleeves',
  notes: 'embroidery on chest panel',
};

function designBody(overrides = {}) {
  return { brief: { ...BRIEF }, count: 2, ...overrides };
}

function presetUsage(env, tailorId, tailorUsed, globalUsed) {
  const keys = usageKeys(tailorId);
  env.STUDIO_KV.store.set(keys.tailor, String(tailorUsed));
  env.STUDIO_KV.store.set(keys.global, String(globalUsed));
  return keys;
}

test('GET /health returns ok, service and model without auth', async () => {
  const res = await worker.fetch(request('/health'), makeEnv());
  assert.equal(res.status, 200);
  const json = await res.json();
  assert.equal(json.ok, true);
  assert.equal(json.service, 'tailorbook-studio');
  assert.equal(json.model, MODEL_ID);
  assert.equal(typeof json.cloud.dbBound, 'boolean'); // presence only, no secrets
  assert.equal(MODEL_ID, '@cf/black-forest-labs/flux-2-klein-4b');
});

test('OPTIONS preflight allows Authorization and Content-Type', async () => {
  const res = await worker.fetch(
    request('/v1/design', { method: 'OPTIONS' }),
    makeEnv(),
  );
  assert.equal(res.status, 204);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), '*');
  assert.match(
    res.headers.get('Access-Control-Allow-Headers'),
    /Authorization/,
  );
});

test('401 for missing or bad token on /v1/*', async () => {
  const env = makeEnv();
  for (const req of [
    request('/v1/credits'),
    request('/v1/credits', { token: 'wrong-token' }),
    request('/v1/design', { method: 'POST', body: designBody() }),
    request('/v1/design', {
      method: 'POST',
      token: 'wrong-token',
      body: designBody(),
    }),
  ]) {
    const res = await worker.fetch(req, env);
    assert.equal(res.status, 401);
    const json = await res.json();
    assert.equal(json.error, 'unauthorized');
    assert.equal(typeof json.message, 'string');
  }
  assert.equal(env.AI.calls.length, 0);
});

test('parsePilotTokens and timingSafeEqual', () => {
  assert.deepEqual(parsePilotTokens('a:reginald, b:ada ,junk,:x,y:'), [
    { token: 'a', tailorId: 'reginald' },
    { token: 'b', tailorId: 'ada' },
  ]);
  assert.deepEqual(parsePilotTokens(undefined), []);
  assert.equal(timingSafeEqual('secret', 'secret'), true);
  assert.equal(timingSafeEqual('secret', 'secrex'), false);
  assert.equal(timingSafeEqual('secret', 'secret-longer'), false);
});

test('GET /v1/credits returns the exact credits shape', async () => {
  const env = makeEnv();
  presetUsage(env, 'reginald', 5, 37);
  const res = await worker.fetch(
    request('/v1/credits', { token: 'token-for-reginald' }),
    env,
  );
  assert.equal(res.status, 200);
  const json = await res.json();
  assert.equal(json.tailorId, 'reginald');
  assert.equal(json.usedToday, 5);
  assert.equal(json.perTailorCap, 24);
  assert.equal(json.remainingToday, 19);
  assert.equal(json.globalUsedToday, 37);
  assert.equal(json.globalCap, 80);
  assert.equal(json.globalRemainingToday, 43);
  assert.match(json.resetsAt, /T00:00:00\.000Z$/);
  assert.ok(new Date(json.resetsAt) > new Date());
});

test('credits are per-tailor: second token maps to its own tailorId', async () => {
  const env = makeEnv();
  const res = await worker.fetch(
    request('/v1/credits', { token: 'token-for-ada' }),
    env,
  );
  const json = await res.json();
  assert.equal(json.tailorId, 'ada-tailor');
  assert.equal(json.usedToday, 0);
  assert.equal(json.remainingToday, 24);
});

test('buildPrompt is structured, ghost mannequin, no people/text/logos', () => {
  const prompt = buildPrompt(BRIEF);
  assert.match(prompt, /ghost mannequin/);
  assert.match(prompt, /agbada/);
  assert.match(prompt, /aso-oke/);
  assert.match(prompt, /deep green and gold/);
  assert.match(prompt, /wedding/);
  assert.match(prompt, /front view/);
  assert.match(prompt, /plain light background/);
  assert.match(prompt, /no head, no face, no neck, no arms, no hands/);
  assert.match(prompt, /no text, no watermark, no logos/i);
  assert.match(prompt, /not a sewing pattern/);
});

test('buildPrompt iteration wording is exact', () => {
  const prompt = buildPrompt(
    {},
    { editInstruction: 'make the sleeves longer', hasParentImage: true },
  );
  assert.ok(
    prompt.startsWith(
      'Edit the reference design sample: make the sleeves longer. ' +
        'Change only this; keep fabric pattern, colours, silhouette and all other details identical.',
    ),
  );
});

test('POST /v1/design success: count 2, KV charged 2, parent is input_image_0', async () => {
  const env = makeEnv();
  const res = await worker.fetch(
    request('/v1/design', {
      method: 'POST',
      token: 'token-for-reginald',
      body: designBody({
        parentImage: { base64: PNG_B64, mimeType: 'image/png' },
        referenceImages: [
          { base64: PNG_B64, mimeType: 'image/png', role: 'fabric' },
        ],
        editInstruction: 'make the sleeves longer',
      }),
    }),
    env,
  );
  assert.equal(res.status, 200);
  const json = await res.json();
  assert.equal(json.images.length, 2);
  assert.deepEqual(json.images[0], { base64: PNG_B64, mimeType: 'image/png' });
  assert.match(json.prompt, /Edit the reference design sample/);
  assert.equal(json.partial, undefined);
  assert.equal(json.credits.usedToday, 2);
  assert.equal(json.credits.remainingToday, 22);
  assert.equal(json.credits.globalUsedToday, 2);
  assert.equal(json.credits.globalRemainingToday, 78);

  const keys = usageKeys('reginald');
  assert.equal(env.STUDIO_KV.store.get(keys.tailor), '2');
  assert.equal(env.STUDIO_KV.store.get(keys.global), '2');
  assert.equal(
    env.STUDIO_KV.putOptions.get(keys.tailor).expirationTtl,
    2 * 24 * 60 * 60,
  );

  assert.equal(env.AI.calls.length, 2);
  const seeds = [];
  for (const call of env.AI.calls) {
    assert.equal(call.model, MODEL_ID);
    assert.match(call.contentType, /^multipart\/form-data; boundary=/);
    assert.match(call.bodyText, /name="input_image_0"/);
    assert.match(call.bodyText, /name="input_image_1"/);
    assert.match(call.bodyText, /name="prompt"/);
    assert.match(call.bodyText, /name="width"\r\n\r\n768/);
    assert.match(call.bodyText, /name="height"\r\n\r\n1024/);
    assert.match(call.bodyText, /name="guidance"/);
    const seed = /name="seed"\r\n\r\n(\d+)/.exec(call.bodyText);
    assert.ok(seed, 'seed field present');
    seeds.push(seed[1]);
  }
  assert.notEqual(seeds[0], seeds[1], 'seed varies per image');
});

test('POST /v1/design text-only: no input images, aspect ratio dimensions', async () => {
  const env = makeEnv();
  const res = await worker.fetch(
    request('/v1/design', {
      method: 'POST',
      token: 'token-for-reginald',
      body: designBody({ count: 1, aspectRatio: '16:9' }),
    }),
    env,
  );
  assert.equal(res.status, 200);
  const json = await res.json();
  assert.match(json.prompt, /ghost mannequin/);
  assert.equal(env.AI.calls.length, 1);
  assert.doesNotMatch(env.AI.calls[0].bodyText, /input_image_/);
  assert.match(env.AI.calls[0].bodyText, /name="width"\r\n\r\n1024/);
  assert.match(env.AI.calls[0].bodyText, /name="height"\r\n\r\n576/);
});

test('binary provider response is converted to base64', async () => {
  const env = makeEnv({
    ai: mockAI(() => new Uint8Array(PNG_BYTES)),
  });
  const res = await worker.fetch(
    request('/v1/design', {
      method: 'POST',
      token: 'token-for-reginald',
      body: designBody({ count: 1 }),
    }),
    env,
  );
  assert.equal(res.status, 200);
  const json = await res.json();
  assert.deepEqual(json.images[0], { base64: PNG_B64, mimeType: 'image/png' });
});

test('partial cap: remaining < count generates only the remaining credits', async () => {
  const env = makeEnv();
  presetUsage(env, 'reginald', 23, 23);
  const res = await worker.fetch(
    request('/v1/design', {
      method: 'POST',
      token: 'token-for-reginald',
      body: designBody({ count: 4 }),
    }),
    env,
  );
  assert.equal(res.status, 200);
  const json = await res.json();
  assert.equal(json.images.length, 1);
  assert.equal(json.partial, true);
  assert.equal(json.credits.usedToday, 24);
  assert.equal(json.credits.remainingToday, 0);
  assert.equal(env.AI.calls.length, 1);
});

test('global cap also limits generation', async () => {
  const env = makeEnv();
  presetUsage(env, 'reginald', 0, 79);
  const res = await worker.fetch(
    request('/v1/design', {
      method: 'POST',
      token: 'token-for-reginald',
      body: designBody({ count: 4 }),
    }),
    env,
  );
  assert.equal(res.status, 200);
  const json = await res.json();
  assert.equal(json.images.length, 1);
  assert.equal(json.partial, true);
  assert.equal(json.credits.globalUsedToday, 80);
  assert.equal(json.credits.globalRemainingToday, 0);
});

test('429 daily_limit at cap, provider not called', async () => {
  const env = makeEnv();
  presetUsage(env, 'reginald', 24, 24);
  const res = await worker.fetch(
    request('/v1/design', {
      method: 'POST',
      token: 'token-for-reginald',
      body: designBody({ count: 1 }),
    }),
    env,
  );
  assert.equal(res.status, 429);
  const json = await res.json();
  assert.equal(json.error, 'daily_limit');
  assert.match(json.resetsAt, /T00:00:00\.000Z$/);
  assert.equal(json.credits.remainingToday, 0);
  assert.equal(json.credits.usedToday, 24);
  assert.equal(env.AI.calls.length, 0);
});

test('provider failure on all images: 502 and charges nothing', async () => {
  const env = makeEnv({
    ai: mockAI(() => {
      throw new Error('provider down');
    }),
  });
  const res = await worker.fetch(
    request('/v1/design', {
      method: 'POST',
      token: 'token-for-reginald',
      body: designBody({ count: 2 }),
    }),
    env,
  );
  assert.equal(res.status, 502);
  const json = await res.json();
  assert.equal(json.error, 'provider_failure');
  assert.equal([...env.STUDIO_KV.store.keys()].filter((k) => k.startsWith('usage:')).length, 0, 'no usage charge on total failure');
});

test('partial provider failure: charges only successes, reports failures', async () => {
  const env = makeEnv({
    ai: mockAI((index) => {
      if (index === 1) throw new Error('one failed');
      return { image: PNG_B64 };
    }),
  });
  const res = await worker.fetch(
    request('/v1/design', {
      method: 'POST',
      token: 'token-for-reginald',
      body: designBody({ count: 2 }),
    }),
    env,
  );
  assert.equal(res.status, 200);
  const json = await res.json();
  assert.equal(json.images.length, 1);
  assert.equal(json.partial, true);
  assert.equal(json.failures, 1);
  assert.equal(json.credits.usedToday, 1);
  const keys = usageKeys('reginald');
  assert.equal(env.STUDIO_KV.store.get(keys.tailor), '1');
  assert.equal(env.STUDIO_KV.store.get(keys.global), '1');
});

test('validation errors: PII, count, aspect, mime, lengths, bad JSON', async () => {
  const cases = [
    ['PII customerName', designBody({ brief: { ...BRIEF, customerName: 'Ada' } })],
    ['PII phone', designBody({ brief: { ...BRIEF, phone: '08030000000' } })],
    ['PII whatsappPhone', designBody({ brief: { ...BRIEF, whatsappPhone: 'x' } })],
    ['PII email', designBody({ brief: { ...BRIEF, email: 'a@b.c' } })],
    ['PII address', designBody({ brief: { ...BRIEF, address: 'somewhere' } })],
    ['PII name', designBody({ brief: { ...BRIEF, name: 'Ada' } })],
    ['count too large', designBody({ count: 5 })],
    ['count zero', designBody({ count: 0 })],
    ['count not integer', designBody({ count: 1.5 })],
    ['bad aspectRatio', designBody({ aspectRatio: '2:1' })],
    [
      'bad mimeType',
      designBody({
        referenceImages: [
          { base64: PNG_B64, mimeType: 'image/gif', role: 'fabric' },
        ],
      }),
    ],
    [
      'bad role',
      designBody({
        referenceImages: [
          { base64: PNG_B64, mimeType: 'image/png', role: 'customer' },
        ],
      }),
    ],
    [
      'invalid base64',
      designBody({
        parentImage: { base64: '!!!not-base64!!!', mimeType: 'image/png' },
      }),
    ],
    ['field too long', designBody({ brief: { ...BRIEF, fabric: 'x'.repeat(501) } })],
    ['notes too long', designBody({ brief: { ...BRIEF, notes: 'x'.repeat(1001) } })],
    ['editInstruction too long', designBody({ editInstruction: 'x'.repeat(1001) })],
    ['empty brief', { brief: {}, count: 1 }],
    ['missing brief', { count: 1 }],
    [
      'too many reference images',
      designBody({
        referenceImages: Array.from({ length: 5 }, () => ({
          base64: PNG_B64,
          mimeType: 'image/png',
          role: 'outfit',
        })),
      }),
    ],
  ];

  for (const [label, body] of cases) {
    const env = makeEnv();
    const res = await worker.fetch(
      request('/v1/design', {
        method: 'POST',
        token: 'token-for-reginald',
        body,
      }),
      env,
    );
    assert.equal(res.status, 400, label);
    const json = await res.json();
    assert.equal(json.error, 'validation', label);
    assert.equal(typeof json.message, 'string', label);
    assert.equal(env.AI.calls.length, 0, label);
  }

  const env = makeEnv();
  const res = await worker.fetch(
    request('/v1/design', {
      method: 'POST',
      token: 'token-for-reginald',
      body: '{not json',
    }),
    env,
  );
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'validation');
});

test('oversized image is rejected', async () => {
  const env = makeEnv();
  const bigBase64 = Buffer.alloc(1.6 * 1024 * 1024, 1).toString('base64');
  const res = await worker.fetch(
    request('/v1/design', {
      method: 'POST',
      token: 'token-for-reginald',
      body: designBody({
        count: 1,
        parentImage: { base64: bigBase64, mimeType: 'image/png' },
      }),
    }),
    env,
  );
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'validation');
  assert.equal(env.AI.calls.length, 0);
});

test('reference images are capped at 4 total including the parent', async () => {
  const env = makeEnv();
  const res = await worker.fetch(
    request('/v1/design', {
      method: 'POST',
      token: 'token-for-reginald',
      body: designBody({
        count: 1,
        parentImage: { base64: PNG_B64, mimeType: 'image/png' },
        referenceImages: Array.from({ length: 4 }, () => ({
          base64: PNG_B64,
          mimeType: 'image/png',
          role: 'outfit',
        })),
      }),
    }),
    env,
  );
  assert.equal(res.status, 200);
  const { bodyText } = env.AI.calls[0];
  assert.match(bodyText, /name="input_image_3"/);
  assert.doesNotMatch(bodyText, /name="input_image_4"/);
});

test('unknown route is 404, wrong method is 405', async () => {
  const env = makeEnv();
  const notFound = await worker.fetch(request('/nope'), env);
  assert.equal(notFound.status, 404);
  assert.equal((await notFound.json()).error, 'not_found');

  const wrongMethod = await worker.fetch(
    request('/v1/credits', { method: 'POST', token: 'token-for-reginald' }),
    env,
  );
  assert.equal(wrongMethod.status, 405);
});
