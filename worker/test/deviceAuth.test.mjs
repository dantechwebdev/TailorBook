import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

import worker, { usageKeys } from '../src/index.js';
import {
  deviceRecordKey, hashPass, parseDevicePass, revokeDevice,
  validateDeviceId,
} from '../src/deviceAuth.js';

const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=';

function uuid(n) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

function makeEnv(overrides = {}) {
  const kv = new Map();
  return {
    PILOT_TOKENS: 'test-token:reginald',
    STUDIO_KV: {
      async get(k, type) {
        const v = kv.get(k);
        if (v === undefined) return null;
        if (type === 'arrayBuffer') return v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength);
        return typeof v === 'string' ? v : new TextDecoder().decode(v);
      },
      async put(k, v) { kv.set(k, typeof v === 'string' ? v : new Uint8Array(v)); },
      async delete(k) { kv.delete(k); },
      store: kv,
    },
    AI: {
      calls: [],
      async run(model, input) {
        this.calls.push({ model, input });
        if (input?.messages) {
          return { response: JSON.stringify({
            construction: 'elongated senator tunic, band collar',
            fabric: 'ankara cotton', details: [], negatives: ['no lapels'],
            plainSummary: 'Senator two-piece, band collar',
          }) };
        }
        return { image: PNG_B64 };
      },
    },
    ...overrides,
  };
}

function req(path, { method = 'GET', token, body, ip } = {}) {
  return new Request(`https://studio.example${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(ip ? { 'cf-connecting-ip': ip } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
}

async function register(env, deviceId, { ip = '203.0.113.1', appVersion = '1.0.4' } = {}) {
  return worker.fetch(req('/v1/register', {
    method: 'POST', ip, body: { deviceId, appVersion },
  }), env);
}

test('POST /v1/register creates a device pass; credits accept it', async () => {
  const env = makeEnv();
  const deviceId = uuid(1);
  const res = await register(env, deviceId);
  assert.equal(res.status, 201);
  const json = await res.json();
  assert.equal(json.deviceId, deviceId);
  assert.equal(json.tailorId, `device:${deviceId}`);
  assert.deepEqual(parseDevicePass(json.pass), { deviceId });
  // 32 random bytes -> 43 base64url chars of secret.
  assert.equal(json.pass.split('.')[2].length, 43);
  assert.equal(json.credits.tailorId, `device:${deviceId}`);
  assert.equal(json.credits.usedToday, 0);
  assert.equal(json.credits.perTailorCap, 24);
  assert.equal(json.credits.remainingToday, 24);
  assert.equal(json.credits.globalCap, 80);
  assert.equal(json.credits.globalRemainingToday, 80);
  assert.match(json.credits.resetsAt, /T00:00:00\.000Z$/);

  const credits = await worker.fetch(
    req('/v1/credits', { token: json.pass }), env,
  );
  assert.equal(credits.status, 200);
  assert.equal((await credits.json()).tailorId, `device:${deviceId}`);
});

test('only the SHA-256 hash of the pass is stored', async () => {
  const env = makeEnv();
  const deviceId = uuid(2);
  const { pass } = await (await register(env, deviceId)).json();

  const raw = env.STUDIO_KV.store.get(deviceRecordKey(deviceId));
  const record = JSON.parse(raw);
  assert.match(record.passHash, /^[0-9a-f]{64}$/);
  assert.equal(
    record.passHash,
    createHash('sha256').update(pass).digest('hex'),
  );
  assert.equal(record.passHash, await hashPass(pass));
  assert.equal(record.appVersion, '1.0.4');
  assert.equal(record.revoked, false);
  assert.ok(record.createdAt);

  // Neither the pass nor its secret part appears anywhere in KV.
  const secret = pass.split('.')[2];
  for (const value of env.STUDIO_KV.store.values()) {
    assert.ok(!String(value).includes(pass));
    assert.ok(!String(value).includes(secret));
  }
});

test('re-registering the same deviceId rotates and invalidates the old pass', async () => {
  const env = makeEnv();
  const deviceId = uuid(3);
  const first = await (await register(env, deviceId)).json();
  const secondRes = await register(env, deviceId, { appVersion: '1.0.5' });
  assert.equal(secondRes.status, 201);
  const second = await secondRes.json();
  assert.notEqual(second.pass, first.pass);

  const oldCredits = await worker.fetch(
    req('/v1/credits', { token: first.pass }), env,
  );
  assert.equal(oldCredits.status, 401);
  assert.equal((await oldCredits.json()).error, 'unauthorized');

  const newCredits = await worker.fetch(
    req('/v1/credits', { token: second.pass }), env,
  );
  assert.equal(newCredits.status, 200);

  // createdAt is preserved across rotation; appVersion updates.
  const record = JSON.parse(env.STUDIO_KV.store.get(deviceRecordKey(deviceId)));
  assert.equal(record.appVersion, '1.0.5');
  assert.ok(record.createdAt <= record.updatedAt);
});

test('revoked device (env list and helper) gets plain 401 and cannot re-register', async () => {
  const deviceId = uuid(4);
  const env = makeEnv({ REVOKED_DEVICES: `${uuid(99)}, ${deviceId}` });
  const res = await register(env, deviceId);
  assert.equal(res.status, 401);
  assert.equal((await res.json()).error, 'unauthorized');

  // Register first, then revoke via env list and via the helper.
  const env2 = makeEnv();
  const { pass } = await (await register(env2, deviceId)).json();
  env2.REVOKED_DEVICES = deviceId;
  const envRevoked = await worker.fetch(req('/v1/credits', { token: pass }), env2);
  assert.equal(envRevoked.status, 401);
  assert.equal((await envRevoked.json()).error, 'unauthorized');

  const env3 = makeEnv();
  const reg3 = await (await register(env3, deviceId)).json();
  await revokeDevice(env3, deviceId);
  const helperRevoked = await worker.fetch(
    req('/v1/credits', { token: reg3.pass }), env3,
  );
  assert.equal(helperRevoked.status, 401);
  const reRegister = await register(env3, deviceId);
  assert.equal(reRegister.status, 401);
});

test('registration rate limit: per deviceId 5/day, then honest 429', async () => {
  const env = makeEnv();
  const deviceId = uuid(5);
  for (let i = 0; i < 5; i += 1) {
    // Vary IP so only the per-device limit can trip.
    const res = await register(env, deviceId, { ip: `203.0.113.${10 + i}` });
    assert.equal(res.status, 201, `registration ${i + 1}`);
  }
  const limited = await register(env, deviceId, { ip: '203.0.113.99' });
  assert.equal(limited.status, 429);
  const json = await limited.json();
  assert.equal(json.error, 'rate_limited');
  assert.match(json.resetsAt, /T00:00:00\.000Z$/);
});

test('registration rate limit: per IP 10/day, then honest 429', async () => {
  const env = makeEnv();
  for (let i = 0; i < 10; i += 1) {
    const res = await register(env, uuid(100 + i), { ip: '198.51.100.7' });
    assert.equal(res.status, 201, `registration ${i + 1}`);
  }
  const limited = await register(env, uuid(200), { ip: '198.51.100.7' });
  assert.equal(limited.status, 429);
  assert.equal((await limited.json()).error, 'rate_limited');
  // A different IP can still register that device.
  const otherIp = await register(env, uuid(200), { ip: '198.51.100.8' });
  assert.equal(otherIp.status, 201);
});

test('pilot tokens still authenticate alongside device passes', async () => {
  const env = makeEnv();
  const { pass } = await (await register(env, uuid(6))).json();

  const pilot = await worker.fetch(
    req('/v1/credits', { token: 'test-token' }), env,
  );
  assert.equal(pilot.status, 200);
  assert.equal((await pilot.json()).tailorId, 'reginald');

  const device = await worker.fetch(req('/v1/credits', { token: pass }), env);
  assert.equal(device.status, 200);

  const garbage = await worker.fetch(
    req('/v1/credits', { token: 'not-a-real-token' }), env,
  );
  assert.equal(garbage.status, 401);
  // Well-formed pass shape but never registered / wrong secret.
  const forged = await worker.fetch(req('/v1/credits', {
    token: `tbdev1.${uuid(7)}.${'A'.repeat(43)}`,
  }), env);
  assert.equal(forged.status, 401);
  const tampered = await worker.fetch(req('/v1/credits', {
    token: `${pass.slice(0, -1)}${pass.endsWith('A') ? 'B' : 'A'}`,
  }), env);
  assert.equal(tampered.status, 401);
});

test('device pass works for design/refine/feedback and charges the per-device cap', async () => {
  const env = makeEnv();
  const deviceId = uuid(8);
  const { pass, tailorId } = await (await register(env, deviceId)).json();

  const design = await worker.fetch(req('/v1/design', {
    method: 'POST', token: pass,
    body: { brief: { outfitType: 'Senator', fabric: 'ankara' }, count: 2 },
  }), env);
  assert.equal(design.status, 200);
  const designJson = await design.json();
  assert.equal(designJson.images.length, 2);
  assert.equal(designJson.credits.tailorId, tailorId);
  assert.equal(designJson.credits.usedToday, 2);
  assert.equal(designJson.credits.remainingToday, 22);
  assert.equal(designJson.credits.globalUsedToday, 2);
  const keys = usageKeys(tailorId);
  assert.equal(env.STUDIO_KV.store.get(keys.tailor), '2');
  assert.equal(env.STUDIO_KV.store.get(keys.global), '2');

  const refine = await worker.fetch(req('/v1/refine', {
    method: 'POST', token: pass,
    body: { brief: { outfitType: 'Senator', notes: 'band collar' } },
  }), env);
  assert.equal(refine.status, 200);
  assert.match((await refine.json()).plainSummary, /Senator/);

  // Feedback needs D1; minimal mock so the auth path is what is tested.
  env.DB = {
    async exec() {},
    prepare() {
      return {
        bind() { return this; },
        async first() { return { id: 'ref-1' }; },
        async run() { return {}; },
        async all() { return { results: [] }; },
      };
    },
  };
  const feedback = await worker.fetch(req('/v1/feedback', {
    method: 'POST', token: pass,
    body: { referenceId: 'ref-1', outcome: 'approved' },
  }), env);
  assert.equal(feedback.status, 200);
  assert.deepEqual(await feedback.json(), { ok: true });
});

test('per-device daily cap (24) is enforced for device passes', async () => {
  const env = makeEnv();
  const { pass, tailorId } = await (await register(env, uuid(9))).json();
  const keys = usageKeys(tailorId);
  env.STUDIO_KV.store.set(keys.tailor, '24');
  env.STUDIO_KV.store.set(keys.global, '24');

  const credits = await worker.fetch(req('/v1/credits', { token: pass }), env);
  const creditsJson = await credits.json();
  assert.equal(creditsJson.usedToday, 24);
  assert.equal(creditsJson.remainingToday, 0);

  const design = await worker.fetch(req('/v1/design', {
    method: 'POST', token: pass,
    body: { brief: { outfitType: 'Senator' }, count: 1 },
  }), env);
  assert.equal(design.status, 429);
  const json = await design.json();
  assert.equal(json.error, 'daily_limit');
  assert.equal(json.credits.tailorId, tailorId);
  assert.equal(json.credits.remainingToday, 0);
  assert.equal(env.AI.calls.length, 0, 'provider not called at cap');
});

test('register validation: deviceId format/length, appVersion, method', async () => {
  const env = makeEnv();
  for (const body of [
    {},
    { deviceId: 'not-a-uuid' },
    { deviceId: uuid(10).slice(0, 35) },
    { deviceId: `${uuid(10)}x` },
    { deviceId: 12345 },
    { deviceId: uuid(10), appVersion: 'x'.repeat(33) },
    { deviceId: uuid(10), appVersion: 'has spaces!' },
    { deviceId: uuid(10), appVersion: 104 },
  ]) {
    const res = await worker.fetch(req('/v1/register', {
      method: 'POST', ip: '203.0.113.50', body,
    }), env);
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.equal((await res.json()).error, 'validation');
  }
  const wrongMethod = await worker.fetch(req('/v1/register'), env);
  assert.equal(wrongMethod.status, 405);

  // Uppercase UUIDs normalize to lowercase; appVersion is optional.
  const upper = await worker.fetch(req('/v1/register', {
    method: 'POST', ip: '203.0.113.51',
    body: { deviceId: uuid(11).toUpperCase() },
  }), env);
  assert.equal(upper.status, 201);
  assert.equal((await upper.json()).deviceId, uuid(11));
  assert.equal(validateDeviceId('nope'), null);
});
