import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/index.js';

// Same D1-shaped real-SQLite wrapper as cloud.test.mjs.
function makeD1() {
  const sqlite = new DatabaseSync(':memory:');
  return {
    _sqlite: sqlite,
    prepare(sql) {
      return {
        bind(...args) { this.args = args; return this; },
        async first() {
          const row = sqlite.prepare(sql).get(...(this.args || []));
          return row ? { ...row } : null;
        },
        async all() {
          return { results: sqlite.prepare(sql).all(...(this.args || []))
            .map((r) => ({ ...r })) };
        },
        async run() {
          sqlite.prepare(sql).run(...(this.args || []));
          return { success: true };
        },
      };
    },
    async exec(sql) { sqlite.exec(sql); return { success: true }; },
  };
}

function makeEnv(overrides = {}) {
  const store = new Map();
  return {
    ADMIN_TOKEN: 'console-admin-token',
    AUTH_SECRET: 'test-auth-secret-at-least-32-characters-long',
    PBKDF2_ITERATIONS: '1000',
    AUTH_TEST_MODE: 'true',
    CLOUD_DB: makeD1(),
    STUDIO_KV: {
      store,
      async get(k) { return store.has(k) ? store.get(k) : null; },
      async put(k, v) { store.set(k, v); },
      async delete(k) { store.delete(k); },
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

const ADMIN = 'console-admin-token';

async function seedTailor(env, email) {
  const reg = await worker.fetch(req('/v1/auth/register', {
    method: 'POST', body: { email, password: 'correct horse battery' },
  }), env);
  const { devVerificationCode } = await reg.json();
  const verify = await worker.fetch(req('/v1/auth/verify', {
    method: 'POST', body: { email, code: devVerificationCode },
  }), env);
  return verify.json(); // tokens + user
}

test('console shell at /admin, /console redirects, gallery embedded section', async () => {
  const env = makeEnv();
  const page = await worker.fetch(req('/admin'), env);
  assert.equal(page.status, 200);
  const html = await page.text();
  for (const label of ['Overview', 'Tailors', 'AI Studio content', 'Usage &amp; health']) {
    assert.match(html, new RegExp(label));
  }
  assert.match(html, /tailorStudioAdminToken/); // same remembered token as gallery
  assert.match(html, /Remember on this device/);
  assert.match(html, /\/admin\/gallery/); // gallery integrated as section
  assert.match(html, /never shown in this console/); // privacy boundary copy

  const redirect = await worker.fetch(req('/console'), env);
  assert.equal(redirect.status, 302);
  assert.equal(redirect.headers.get('location'), '/admin');

  const gallery = await worker.fetch(req('/admin/gallery'), env);
  assert.equal(gallery.status, 200);
  assert.match(await gallery.text(), /Reference Gallery/);
});

test('console API requires the same ADMIN_TOKEN (503 unset, 401 wrong)', async () => {
  const unset = makeEnv({ ADMIN_TOKEN: undefined });
  const r1 = await worker.fetch(req('/admin/api/console/overview'), unset);
  assert.equal(r1.status, 503);
  assert.equal((await r1.json()).error, 'setup_required');

  const env = makeEnv();
  const r2 = await worker.fetch(
    req('/admin/api/console/overview', { token: 'wrong' }), env,
  );
  assert.equal(r2.status, 401);
  const r3 = await worker.fetch(req('/admin/api/console/tailors'), env);
  assert.equal(r3.status, 401);
});

test('overview + tailors + usage show real seeded numbers, metadata only', async () => {
  const env = makeEnv();
  const ada = await seedTailor(env, 'ada@example.com');
  await seedTailor(env, 'bola@example.com');
  // One pending (unverified) account.
  await worker.fetch(req('/v1/auth/register', {
    method: 'POST', body: { email: 'pending@example.com', password: 'correct horse battery' },
  }), env);
  // Ada syncs a customer record + links a device; samples used today.
  await worker.fetch(req('/v1/sync/push', {
    method: 'POST', token: ada.accessToken,
    body: { entries: [{
      tableName: 'customers', recordId: 'c1',
      payload: { name: 'Secret Customer', phone: '08030000000' },
      updatedAt: new Date().toISOString(),
    }] },
  }), env);
  const deviceId = crypto.randomUUID();
  const deviceRes = await worker.fetch(req('/v1/register', {
    method: 'POST', token: ada.accessToken, body: { deviceId, appVersion: '1.0.5' },
  }), env);
  assert.equal(deviceRes.status, 201);
  const today = new Date().toISOString().slice(0, 10);
  env.STUDIO_KV.store.set(`usage:${today}:global`, '7');
  env.STUDIO_KV.store.set(`usage:${today}:device:${deviceId}`, '3');
  env.STUDIO_KV.store.set(`metrics:${today}:fallbacks`, '2');
  env.STUDIO_KV.store.set(`metrics:${today}:refinements`, '5');

  const overview = await (await worker.fetch(
    req('/admin/api/console/overview', { token: ADMIN }), env,
  )).json();
  assert.equal(overview.cloudConfigured, true);
  assert.equal(overview.tailors.total, 3);
  assert.equal(overview.tailors.verified, 2);
  assert.equal(overview.tailors.pending, 1);
  assert.equal(overview.tailors.signupsToday, 3);
  assert.equal(overview.tailors.activeToday, 2);
  assert.equal(overview.samplesToday, 7);
  assert.equal(overview.tailors.recordsSynced, 1);
  assert.equal(overview.tailors.devicesLinked, 1);

  const list = await (await worker.fetch(
    req('/admin/api/console/tailors', { token: ADMIN }), env,
  )).json();
  assert.equal(list.tailors.length, 3);
  const adaRow = list.tailors.find((t) => t.email === 'ada@example.com');
  assert.equal(adaRow.status, 'active');
  assert.equal(adaRow.plan, 'free');
  assert.equal(adaRow.samplesUsedToday, 3);
  assert.equal(adaRow.recordsSynced, 1);
  assert.ok(adaRow.lastActiveAt);
  const pendingRow = list.tailors.find((t) => t.email === 'pending@example.com');
  assert.equal(pendingRow.status, 'pending');
  // PRIVACY: no record payload content anywhere in console responses.
  const serialized = JSON.stringify(list) + JSON.stringify(overview);
  assert.ok(!serialized.includes('Secret Customer'));
  assert.ok(!serialized.includes('08030000000'));
  assert.ok(!serialized.includes('payload'));

  const search = await (await worker.fetch(
    req('/admin/api/console/tailors?search=bola', { token: ADMIN }), env,
  )).json();
  assert.equal(search.tailors.length, 1);
  assert.equal(search.tailors[0].email, 'bola@example.com');

  const detail = await (await worker.fetch(
    req(`/admin/api/console/tailors/${ada.user.id}`, { token: ADMIN }), env,
  )).json();
  assert.equal(detail.tailor.recordsByTable.customers, 1); // count only
  assert.equal(detail.tailor.devices.length, 1);
  assert.ok(detail.tailor.sessions.active >= 1);
  assert.ok(!JSON.stringify(detail).includes('Secret Customer'));

  const usage = await (await worker.fetch(
    req('/admin/api/console/usage', { token: ADMIN }), env,
  )).json();
  assert.equal(usage.today.samples, 7);
  assert.equal(usage.today.fallbacks, 2);
  assert.equal(usage.today.refinements, 5);
  assert.equal(usage.last7Days.length, 7);
  assert.equal(usage.caps.globalCap, 80);
  assert.equal(usage.health.authSecretSet, true);
  assert.equal(usage.health.emailSendingSet, false);
  assert.ok(!JSON.stringify(usage).includes('console-admin-token'));
});

test('suspend kills sign-in + sessions, reactivate restores, plan toggles', async () => {
  const env = makeEnv();
  const tailor = await seedTailor(env, 'suspend.me@example.com');

  const suspended = await worker.fetch(req(
    `/admin/api/console/tailors/${tailor.user.id}/suspend`,
    { method: 'POST', token: ADMIN },
  ), env);
  assert.equal(suspended.status, 200);
  assert.equal((await suspended.json()).status, 'suspended');

  const account = await worker.fetch(
    req('/v1/account', { token: tailor.accessToken }), env,
  );
  assert.equal(account.status, 403);
  assert.equal((await account.json()).error, 'account_suspended');

  const login = await worker.fetch(req('/v1/auth/login', {
    method: 'POST',
    body: { email: 'suspend.me@example.com', password: 'correct horse battery' },
  }), env);
  assert.equal(login.status, 403);

  const refresh = await worker.fetch(req('/v1/auth/refresh', {
    method: 'POST', body: { refreshToken: tailor.refreshToken },
  }), env);
  assert.equal(refresh.status, 401); // sessions revoked at suspend

  const plan = await worker.fetch(req(
    `/admin/api/console/tailors/${tailor.user.id}/plan`,
    { method: 'POST', token: ADMIN, body: { plan: 'premium' } },
  ), env);
  assert.equal((await plan.json()).plan, 'premium');
  const badPlan = await worker.fetch(req(
    `/admin/api/console/tailors/${tailor.user.id}/plan`,
    { method: 'POST', token: ADMIN, body: { plan: 'gold' } },
  ), env);
  assert.equal(badPlan.status, 400);

  const reactivated = await worker.fetch(req(
    `/admin/api/console/tailors/${tailor.user.id}/reactivate`,
    { method: 'POST', token: ADMIN },
  ), env);
  assert.equal((await reactivated.json()).status, 'active');
  const login2 = await worker.fetch(req('/v1/auth/login', {
    method: 'POST',
    body: { email: 'suspend.me@example.com', password: 'correct horse battery' },
  }), env);
  assert.equal(login2.status, 200);
  assert.equal((await login2.json()).user.plan, 'premium');

  const missing = await worker.fetch(req(
    '/admin/api/console/tailors/nope/suspend',
    { method: 'POST', token: ADMIN },
  ), env);
  assert.equal(missing.status, 404);
});

test('honest empty / not-configured states, no fake numbers', async () => {
  // Configured but zero accounts.
  const env = makeEnv();
  const overview = await (await worker.fetch(
    req('/admin/api/console/overview', { token: ADMIN }), env,
  )).json();
  assert.equal(overview.tailors.total, 0);
  assert.equal(overview.samplesToday, 0);
  const list = await (await worker.fetch(
    req('/admin/api/console/tailors', { token: ADMIN }), env,
  )).json();
  assert.deepEqual(list.tailors, []);

  // No DB bound at all: cloud not configured, samples still real from KV.
  const noDb = makeEnv({ CLOUD_DB: undefined, DB: undefined });
  const today = new Date().toISOString().slice(0, 10);
  noDb.STUDIO_KV.store.set(`usage:${today}:global`, '4');
  const overview2 = await (await worker.fetch(
    req('/admin/api/console/overview', { token: ADMIN }), noDb,
  )).json();
  assert.equal(overview2.cloudConfigured, false);
  assert.equal(overview2.tailors, null);
  assert.equal(overview2.samplesToday, 4);
  const list2 = await (await worker.fetch(
    req('/admin/api/console/tailors', { token: ADMIN }), noDb,
  )).json();
  assert.equal(list2.cloudConfigured, false);
  assert.deepEqual(list2.tailors, []);
  assert.match(list2.message, /not set up yet/);
});

test('announcements CRUD + targeted public feed (auth optional)', async () => {
  const env = makeEnv();
  const free = await seedTailor(env, 'free@example.com');
  const premium = await seedTailor(env, 'premium@example.com');
  await worker.fetch(req(`/admin/api/console/tailors/${premium.user.id}/plan`, {
    method: 'POST', token: ADMIN, body: { plan: 'premium' },
  }), env);

  const create = async (body) => {
    const res = await worker.fetch(req('/admin/api/console/announcements', {
      method: 'POST', token: ADMIN, body,
    }), env);
    return { status: res.status, json: await res.json() };
  };
  const all = await create({ title: 'Hello all', message: 'For everyone', target: 'all' });
  assert.equal(all.status, 201);
  await create({ title: 'Free only', message: 'For free plan', target: 'free', frequencyCap: 3 });
  await create({ title: 'Inactive only', message: 'Come back', target: 'inactive' });
  const off = await create({ title: 'Hidden', message: 'Off', target: 'all', active: false });
  const future = await create({
    title: 'Later', message: 'Not yet', target: 'all',
    startsAt: new Date(Date.now() + 86400e3).toISOString(),
  });
  assert.equal(future.status, 201);
  const bad = await create({ title: 'X', message: 'Y', target: 'everybody' });
  assert.equal(bad.status, 400);

  const titles = async (token) => {
    const res = await worker.fetch(req('/v1/announcements', { token }), env);
    assert.equal(res.status, 200);
    return (await res.json()).announcements.map((a) => a.title);
  };
  assert.deepEqual(await titles(undefined), ['Hello all']); // anonymous: all only
  assert.deepEqual((await titles(free.accessToken)).sort(), ['Free only', 'Hello all']);
  assert.deepEqual(await titles(premium.accessToken), ['Hello all']);

  // Inactive targeting: backdate lastActiveAt beyond 14 days.
  env.CLOUD_DB._sqlite.prepare('UPDATE users SET lastActiveAt = ? WHERE id = ?')
    .run(new Date(Date.now() - 20 * 86400e3).toISOString(), free.user.id);
  assert.ok((await titles(free.accessToken)).includes('Inactive only'));

  // PATCH + DELETE via console; admin auth required.
  const patch = await worker.fetch(
    req(`/admin/api/console/announcements/${off.json.announcement.id}`, {
      method: 'PATCH', token: ADMIN, body: { active: true, title: 'Now visible' },
    }), env,
  );
  assert.equal(patch.status, 200);
  assert.ok((await titles(undefined)).includes('Now visible'));
  const del = await worker.fetch(
    req(`/admin/api/console/announcements/${off.json.announcement.id}`, {
      method: 'DELETE', token: ADMIN,
    }), env,
  );
  assert.equal(del.status, 200);
  assert.ok(!(await titles(undefined)).includes('Now visible'));
  const unauth = await worker.fetch(req('/admin/api/console/announcements'), env);
  assert.equal(unauth.status, 401);
});

test('app-update config + per-tailor update nudge + ack', async () => {
  const env = makeEnv();
  const tailor = await seedTailor(env, 'nudge@example.com');

  const before = await (await worker.fetch(req('/v1/app-update'), env)).json();
  assert.equal(before.appUpdate.latestVersion, null);
  assert.equal(before.appUpdate.urgency, 'optional');

  const save = await worker.fetch(req('/admin/api/console/app-update', {
    method: 'PUT', token: ADMIN,
    body: {
      latestVersion: '1.0.6', minSupportedVersion: '1.0.5',
      message: 'A new TailorBook is ready.', urgency: 'required',
      storeUrl: 'https://play.google.com/store/apps/details?id=com.tailorbook.app',
    },
  }), env);
  assert.equal(save.status, 200);
  const badVersion = await worker.fetch(req('/admin/api/console/app-update', {
    method: 'PUT', token: ADMIN, body: { latestVersion: 'v2', urgency: 'optional' },
  }), env);
  assert.equal(badVersion.status, 400);
  const badUrgency = await worker.fetch(req('/admin/api/console/app-update', {
    method: 'PUT', token: ADMIN, body: { urgency: 'mandatory' },
  }), env);
  assert.equal(badUrgency.status, 400);

  const pub = await (await worker.fetch(
    req('/v1/app-update', { token: tailor.accessToken }), env,
  )).json();
  assert.equal(pub.appUpdate.latestVersion, '1.0.6');
  assert.equal(pub.appUpdate.urgency, 'required');
  assert.equal(pub.updateNudge, false);

  const nudge = await worker.fetch(req(
    `/admin/api/console/tailors/${tailor.user.id}/update-nudge`,
    { method: 'POST', token: ADMIN, body: { nudge: true } },
  ), env);
  assert.equal((await nudge.json()).updateNudge, true);
  const list = await (await worker.fetch(
    req('/admin/api/console/tailors', { token: ADMIN }), env,
  )).json();
  assert.equal(list.tailors[0].updateNudge, true);
  const pub2 = await (await worker.fetch(
    req('/v1/app-update', { token: tailor.accessToken }), env,
  )).json();
  assert.equal(pub2.updateNudge, true);

  const ack = await worker.fetch(req('/v1/app-update/ack', {
    method: 'POST', token: tailor.accessToken, body: {},
  }), env);
  assert.equal(ack.status, 200);
  const pub3 = await (await worker.fetch(
    req('/v1/app-update', { token: tailor.accessToken }), env,
  )).json();
  assert.equal(pub3.updateNudge, false);
});

test('feature flags: seeded, public read, console toggle enforces', async () => {
  const env = makeEnv();
  const pub = await (await worker.fetch(req('/v1/flags'), env)).json();
  assert.equal(pub.flags.cloud_accounts, true);
  assert.equal(pub.flags.cloud_sync, true);
  assert.equal(pub.flags.premium_billing, false);

  const list = await (await worker.fetch(
    req('/admin/api/console/flags', { token: ADMIN }), env,
  )).json();
  assert.ok(list.flags.some((f) => f.key === 'announcements' && f.enabled));

  const off = await worker.fetch(req('/admin/api/console/flags/cloud_sync', {
    method: 'PATCH', token: ADMIN, body: { enabled: false },
  }), env);
  assert.equal(off.status, 200);
  const tailor = await seedTailor(env, 'flagged@example.com');
  const push = await worker.fetch(req('/v1/sync/push', {
    method: 'POST', token: tailor.accessToken, body: { entries: [] },
  }), env);
  assert.equal(push.status, 403);
  assert.equal((await push.json()).error, 'feature_disabled');

  await worker.fetch(req('/admin/api/console/flags/cloud_sync', {
    method: 'PATCH', token: ADMIN, body: { enabled: true },
  }), env);
  const push2 = await worker.fetch(req('/v1/sync/push', {
    method: 'POST', token: tailor.accessToken, body: { entries: [] },
  }), env);
  assert.equal(push2.status, 200);

  const unknown = await worker.fetch(req('/admin/api/console/flags/nope', {
    method: 'PATCH', token: ADMIN, body: { enabled: true },
  }), env);
  assert.equal(unknown.status, 404);
});

test('audit log records admin actions and auth events, metadata only', async () => {
  const env = makeEnv();
  const tailor = await seedTailor(env, 'audited@example.com');
  await worker.fetch(req(`/admin/api/console/tailors/${tailor.user.id}/plan`, {
    method: 'POST', token: ADMIN, body: { plan: 'premium' },
  }), env);
  await worker.fetch(req(`/admin/api/console/tailors/${tailor.user.id}/suspend`, {
    method: 'POST', token: ADMIN,
  }), env);
  const audit = await (await worker.fetch(
    req('/admin/api/console/audit', { token: ADMIN }), env,
  )).json();
  const actions = audit.entries.map((e) => e.action);
  assert.ok(actions.includes('auth.register'));
  assert.ok(actions.includes('auth.verify'));
  assert.ok(actions.includes('admin.tailor.plan'));
  assert.ok(actions.includes('admin.tailor.suspend'));
  const serialized = JSON.stringify(audit);
  assert.ok(!serialized.includes('correct horse'));
  assert.ok(!serialized.includes('console-admin-token'));
  const filtered = await (await worker.fetch(
    req('/admin/api/console/audit?action=admin.tailor.plan', { token: ADMIN }), env,
  )).json();
  assert.equal(filtered.entries.length, 1);
  assert.equal(filtered.entries[0].detail.plan, 'premium');
});

test('pilot cohort flag on accounts + console toggle + overview count', async () => {
  const env = makeEnv();
  const tailor = await seedTailor(env, 'pilot@example.com');
  assert.equal(tailor.user.cohort, 'pilot'); // free pilot by default
  const overview = await (await worker.fetch(
    req('/admin/api/console/overview', { token: ADMIN }), env,
  )).json();
  assert.equal(overview.tailors.pilotCohort, 1);
  const moved = await worker.fetch(req(
    `/admin/api/console/tailors/${tailor.user.id}/cohort`,
    { method: 'POST', token: ADMIN, body: { cohort: 'general' } },
  ), env);
  assert.equal((await moved.json()).cohort, 'general');
  const list = await (await worker.fetch(
    req('/admin/api/console/tailors', { token: ADMIN }), env,
  )).json();
  assert.equal(list.tailors[0].cohort, 'general');
});

test('exact D1 counters increment on generation; usage shows limits honesty', async () => {
  const env = makeEnv({
    PILOT_TOKENS: 'test-token:reginald',
    AI: {
      async run(model, input) {
        if (input?.messages) {
          return { response: JSON.stringify({
            construction: 'senator tunic', fabric: 'ankara', details: [],
            negatives: [], plainSummary: 'Senator',
          }) };
        }
        return { image: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=' };
      },
    },
  });
  const design = await worker.fetch(req('/v1/design', {
    method: 'POST', token: 'test-token',
    body: { brief: { outfitType: 'Senator' }, count: 2 },
  }), env);
  assert.equal(design.status, 200);
  const today = new Date().toISOString().slice(0, 10);
  const row = env.CLOUD_DB._sqlite.prepare(
    `SELECT count FROM usage_counters WHERE subjectType='global'
     AND subjectId='global' AND day=? AND kind='samples'`,
  ).get(today);
  assert.equal(row.count, 2);
  const tailorRow = env.CLOUD_DB._sqlite.prepare(
    `SELECT count FROM usage_counters WHERE subjectType='tailor'
     AND subjectId='reginald' AND day=? AND kind='samples'`,
  ).get(today);
  assert.equal(tailorRow.count, 2);

  const usage = await (await worker.fetch(
    req('/admin/api/console/usage', { token: ADMIN }), env,
  )).json();
  assert.equal(usage.today.samples, 2); // exact D1 counter preferred
  assert.ok(Array.isArray(usage.limits) && usage.limits.length >= 5);
  const workers = usage.limits.find((l) => l.name.includes('Workers requests'));
  assert.equal(workers.used, null); // honest: not measured in-console
  assert.match(workers.note, /dashboard/);
  const samples = usage.limits.find((l) => l.name.includes('Studio samples'));
  assert.equal(samples.used, 2);
  assert.match(samples.note, /429/);
});

test('console + gallery page scripts parse as valid JS', async () => {
  const env = makeEnv();
  for (const path of ['/admin', '/admin/gallery']) {
    const html = await (await worker.fetch(req(path), env)).text();
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
      .map((m) => m[1]);
    assert.ok(scripts.length >= 1, `${path} has a script`);
    for (const script of scripts) {
      assert.doesNotThrow(() => new Function(script), `${path} script parses`);
    }
  }
});
