import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';

const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=';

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
            construction: 'elongated senator tunic, band collar, concealed placket',
            fabric: 'ankara cotton', details: ['chest stone work'],
            negatives: ['no lapels'], plainSummary: 'Senator two-piece, band collar, chest stone work',
          }) };
        }
        return { image: PNG_B64 };
      },
    },
    ...overrides,
  };
}
function req(path, { method = 'GET', token, body } = {}) {
  return new Request(`https://studio.example${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
}

test('POST /v1/refine returns plain summary', async () => {
  const env = makeEnv();
  const res = await worker.fetch(req('/v1/refine', {
    method: 'POST', token: 'test-token',
    body: { brief: { outfitType: 'Senator', notes: 'complete up and down, Chinese collar, stone work for chest' } },
  }), env);
  assert.equal(res.status, 200);
  const json = await res.json();
  assert.equal(json.refinerUsed, true);
  assert.match(json.plainSummary, /Senator/);
});

test('POST /v1/design includes refiner + reference fields, backward compatible', async () => {
  const env = makeEnv();
  const res = await worker.fetch(req('/v1/design', {
    method: 'POST', token: 'test-token',
    body: { brief: { outfitType: 'Senator', fabric: 'ankara' }, count: 1 },
  }), env);
  assert.equal(res.status, 200);
  const json = await res.json();
  assert.equal(json.images.length, 1);
  assert.equal(json.refinerUsed, true);
  assert.match(json.refinedSummary, /Senator/);
  assert.equal(json.referenceUsed, null); // no DB bound in this env
  assert.ok(json.credits);
});

test('design still generates when refiner model fails (fallback)', async () => {
  const env = makeEnv();
  env.AI.run = async function (model, input) {
    if (input?.messages) throw new Error('text model down');
    return { image: PNG_B64 };
  };
  const res = await worker.fetch(req('/v1/design', {
    method: 'POST', token: 'test-token',
    body: { brief: { outfitType: 'Senator', fabric: 'ankara' }, count: 1 },
  }), env);
  assert.equal(res.status, 200);
  const json = await res.json();
  assert.equal(json.refinerUsed, false);
  assert.ok(json.refinerFallback);
  assert.match(json.prompt, /senator/i);
});

test('admin console loads; admin API setup-required without ADMIN_TOKEN', async () => {
  const env = makeEnv();
  const page = await worker.fetch(req('/admin'), env);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /Owner Console/);
  assert.match(html, /AI Studio content/);
  const gallery = await worker.fetch(req('/admin/gallery'), env);
  assert.equal(gallery.status, 200);
  assert.match(await gallery.text(), /Reference Gallery/);
  const api = await worker.fetch(req('/admin/api/designs'), env);
  assert.equal(api.status, 503);
  assert.equal((await api.json()).error, 'setup_required');
});

test('admin API rejects wrong token, accepts right token', async () => {
  const env = makeEnv({ ADMIN_TOKEN: 'admin-secret' });
  const bad = await worker.fetch(req('/admin/api/taxonomy', { token: 'nope' }), env);
  assert.equal(bad.status, 401);
  const good = await worker.fetch(req('/admin/api/taxonomy', { token: 'admin-secret' }), env);
  assert.equal(good.status, 200);
  const json = await good.json();
  assert.ok(json.style.includes('agbada'));
});

test('gallery admin page persists token, auto-loads, renders image grid + upload tab', async () => {
  const env = makeEnv({ ADMIN_TOKEN: 'admin-secret' });
  const page = await worker.fetch(req('/admin/gallery'), env);
  const html = await page.text();
  assert.match(html, /localStorage\.setItem\(LS_KEY/);
  assert.match(html, /Remember on this device/);
  assert.match(html, /Forget token/);
  assert.match(html, /loginAndLoad\(\)/); // auto-load on open with saved token
  assert.match(html, /URL\.createObjectURL/); // authenticated blob image previews
  assert.match(html, /revokeObjectURL/);
  assert.match(html, /Post a design/);
  assert.match(html, /statusFilter/);
  assert.match(html, /Wrong admin token/);
  assert.doesNotMatch(html, /sessionStorage\.setItem\('adminToken'/);
});
