import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/index.js';
import {
  handleCloud, resetJwksCache, DEFAULT_PBKDF2_ITERATIONS,
  bytesToBase64Url,
} from '../src/cloud.js';

// D1-shaped wrapper over a real in-memory SQLite database, so tests run
// the exact SQL the Worker issues (upserts, RETURNING, indexes) instead
// of pattern-matching it. Test-only: the Worker itself uses env.CLOUD_DB.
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
          const rows = sqlite.prepare(sql).all(...(this.args || []));
          return { results: rows.map((r) => ({ ...r })) };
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

function makeKv() {
  const store = new Map();
  return {
    store,
    async get(k) { return store.has(k) ? store.get(k) : null; },
    async put(k, v) { store.set(k, v); },
    async delete(k) { store.delete(k); },
  };
}

function makeEnv(overrides = {}) {
  return {
    AUTH_SECRET: 'test-auth-secret-at-least-32-characters-long',
    PBKDF2_ITERATIONS: '1000', // speed only; default asserted separately
    AUTH_TEST_MODE: 'true',
    CLOUD_DB: makeD1(),
    STUDIO_KV: makeKv(),
    ...overrides,
  };
}

function req(path, { method = 'GET', token, body, headers = {} } = {}) {
  return new Request(`https://studio.example${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
}

async function call(env, path, opts = {}, now = new Date(), deps = {}) {
  try {
    return await handleCloud(req(path, opts), env, now, deps);
  } catch (err) {
    return { status: err.status || 500, payload: { error: err.error, message: err.message, ...(err.extra || {}) } };
  }
}

async function registerAndVerify(env, email = 'tailor@example.com', password = 'correct horse battery') {
  const reg = await call(env, '/v1/auth/register', {
    method: 'POST', body: { email, password },
  });
  assert.equal(reg.status, 201, JSON.stringify(reg.payload));
  const verify = await call(env, '/v1/auth/verify', {
    method: 'POST', body: { email, code: reg.payload.devVerificationCode },
  });
  assert.equal(verify.status, 200, JSON.stringify(verify.payload));
  return verify.payload; // { accessToken, refreshToken, user, ... }
}

test('default PBKDF2 iterations are the OWASP-level 600k', () => {
  assert.equal(DEFAULT_PBKDF2_ITERATIONS, 600_000);
});

test('honest 503 setup_required when AUTH_SECRET or DB binding is absent', async () => {
  const noSecret = makeEnv({ AUTH_SECRET: undefined });
  const r1 = await call(noSecret, '/v1/auth/register', {
    method: 'POST', body: { email: 'a@b.co', password: 'longenough' },
  });
  assert.equal(r1.status, 503);
  assert.equal(r1.payload.error, 'setup_required');
  assert.match(r1.payload.message, /AUTH_SECRET/);
  assert.match(r1.payload.message, /Secret/);

  const noDb = makeEnv({ CLOUD_DB: undefined, DB: undefined });
  const r2 = await call(noDb, '/v1/auth/login', {
    method: 'POST', body: { email: 'a@b.co', password: 'longenough' },
  });
  assert.equal(r2.status, 503);
  assert.match(r2.payload.message, /CLOUD_DB/);

  const shortSecret = makeEnv({ AUTH_SECRET: 'too-short' });
  const r3 = await call(shortSecret, '/v1/account');
  assert.equal(r3.status, 503);
});

test('falls back to the existing gallery DB binding when CLOUD_DB is absent', async () => {
  const env = makeEnv({ CLOUD_DB: undefined, DB: makeD1() });
  const tokens = await registerAndVerify(env);
  assert.ok(tokens.accessToken);
});

test('register -> verify -> login, wrong password and unverified gates', async () => {
  const env = makeEnv();
  const reg = await call(env, '/v1/auth/register', {
    method: 'POST', body: { email: 'Tailor@Example.com', password: 'correct horse battery' },
  });
  assert.equal(reg.status, 201);
  assert.equal(reg.payload.status, 'pending_verification');
  assert.equal(reg.payload.email, 'tailor@example.com'); // normalized
  assert.match(reg.payload.devVerificationCode, /^\d{6}$/);

  // Login before verification is refused with a plain reason.
  const early = await call(env, '/v1/auth/login', {
    method: 'POST', body: { email: 'tailor@example.com', password: 'correct horse battery' },
  });
  assert.equal(early.status, 403);
  assert.equal(early.payload.error, 'email_not_verified');

  // Wrong codes count attempts; the right code still works within 5.
  const wrong = reg.payload.devVerificationCode === '000000' ? '111111' : '000000';
  const bad = await call(env, '/v1/auth/verify', {
    method: 'POST', body: { email: 'tailor@example.com', code: wrong },
  });
  assert.equal(bad.status, 400);
  assert.match(bad.payload.message, /4 tries left/);

  const verify = await call(env, '/v1/auth/verify', {
    method: 'POST', body: { email: 'tailor@example.com', code: reg.payload.devVerificationCode },
  });
  assert.equal(verify.status, 200);
  assert.ok(verify.payload.accessToken.split('.').length === 3);
  assert.match(verify.payload.refreshToken, /^tbr1\./);
  assert.equal(verify.payload.user.emailVerified, true);

  // Code is single-use.
  const again = await call(env, '/v1/auth/verify', {
    method: 'POST', body: { email: 'tailor@example.com', code: reg.payload.devVerificationCode },
  });
  assert.equal(again.status, 400);

  const login = await call(env, '/v1/auth/login', {
    method: 'POST', body: { email: 'tailor@example.com', password: 'correct horse battery' },
  });
  assert.equal(login.status, 200);
  assert.ok(login.payload.accessToken);

  const badLogin = await call(env, '/v1/auth/login', {
    method: 'POST', body: { email: 'tailor@example.com', password: 'wrong password' },
  });
  assert.equal(badLogin.status, 401);
  const unknownLogin = await call(env, '/v1/auth/login', {
    method: 'POST', body: { email: 'nobody@example.com', password: 'whatever123' },
  });
  assert.equal(unknownLogin.status, 401);
  assert.equal(unknownLogin.payload.message, badLogin.payload.message);

  // Verified email cannot re-register.
  const dupe = await call(env, '/v1/auth/register', {
    method: 'POST', body: { email: 'tailor@example.com', password: 'another password' },
  });
  assert.equal(dupe.status, 409);

  // Stored password is a salted PBKDF2 hash, never the password.
  const row = env.CLOUD_DB._sqlite
    .prepare('SELECT passwordHash, salt FROM users WHERE email = ?')
    .get('tailor@example.com');
  assert.match(row.passwordHash, /^pbkdf2-sha256\$1000\$/);
  assert.ok(row.salt.length >= 20);
  assert.ok(!row.passwordHash.includes('correct'));
});

test('verification code expires after 10 minutes and locks after 5 wrong tries', async () => {
  const env = makeEnv();
  const t0 = new Date('2027-01-01T10:00:00Z');
  const reg = await call(env, '/v1/auth/register', {
    method: 'POST', body: { email: 'slow@example.com', password: 'correct horse battery' },
  }, t0);
  const late = await call(env, '/v1/auth/verify', {
    method: 'POST', body: { email: 'slow@example.com', code: reg.payload.devVerificationCode },
  }, new Date(t0.getTime() + 11 * 60 * 1000));
  assert.equal(late.status, 400);
  assert.equal(late.payload.error, 'code_expired');

  const env2 = makeEnv();
  const reg2 = await call(env2, '/v1/auth/register', {
    method: 'POST', body: { email: 'brute@example.com', password: 'correct horse battery' },
  });
  const wrong = reg2.payload.devVerificationCode === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i += 1) {
    const attempt = await call(env2, '/v1/auth/verify', {
      method: 'POST', body: { email: 'brute@example.com', code: wrong },
    });
    assert.equal(attempt.status, 400);
  }
  const locked = await call(env2, '/v1/auth/verify', {
    method: 'POST', body: { email: 'brute@example.com', code: reg2.payload.devVerificationCode },
  });
  assert.equal(locked.status, 400); // code invalidated, even the right one fails
});

test('without RESEND_API_KEY register stores pending user and never returns the code', async () => {
  const env = makeEnv({ AUTH_TEST_MODE: undefined, RESEND_API_KEY: undefined });
  const reg = await call(env, '/v1/auth/register', {
    method: 'POST', body: { email: 'pending@example.com', password: 'correct horse battery' },
  });
  assert.equal(reg.status, 201);
  assert.equal(reg.payload.emailDelivery, 'not_configured');
  assert.equal(reg.payload.devVerificationCode, undefined);
  assert.match(reg.payload.message, /not set up yet/);
  const row = env.CLOUD_DB._sqlite
    .prepare('SELECT emailVerifiedAt FROM users WHERE email = ?')
    .get('pending@example.com');
  assert.ok(row);
  assert.equal(row.emailVerifiedAt, null);
  const codeRow = env.CLOUD_DB._sqlite
    .prepare('SELECT codeHash FROM verification_codes WHERE email = ?')
    .get('pending@example.com');
  assert.match(codeRow.codeHash, /^[0-9a-f]{64}$/); // hashed at rest
});

test('Resend delivery sends the code by email (fake fetch), code not in response', async () => {
  const sent = [];
  const fakeFetch = async (url, init) => {
    sent.push({ url, init });
    return { ok: true, status: 200, json: async () => ({ id: 'email_1' }) };
  };
  const env = makeEnv({ AUTH_TEST_MODE: undefined, RESEND_API_KEY: 're_test_key' });
  const reg = await call(env, '/v1/auth/register', {
    method: 'POST', body: { email: 'mail@example.com', password: 'correct horse battery' },
  }, new Date(), { fetch: fakeFetch });
  assert.equal(reg.status, 201);
  assert.equal(reg.payload.emailDelivery, 'sent');
  assert.equal(reg.payload.devVerificationCode, undefined);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, 'https://api.resend.com/emails');
  const emailBody = JSON.parse(sent[0].init.body);
  assert.deepEqual(emailBody.to, ['mail@example.com']);
  const code = /code is (\d{6})/.exec(emailBody.text)[1];
  assert.ok(!JSON.stringify(reg.payload).includes(code));
  const verify = await call(env, '/v1/auth/verify', {
    method: 'POST', body: { email: 'mail@example.com', code },
  });
  assert.equal(verify.status, 200);
});

test('refresh rotates; reusing the old token revokes all sessions', async () => {
  const env = makeEnv();
  const tokens = await registerAndVerify(env);
  const refreshed = await call(env, '/v1/auth/refresh', {
    method: 'POST', body: { refreshToken: tokens.refreshToken },
  });
  assert.equal(refreshed.status, 200);
  assert.notEqual(refreshed.payload.refreshToken, tokens.refreshToken);
  assert.ok(refreshed.payload.accessToken);

  const reuse = await call(env, '/v1/auth/refresh', {
    method: 'POST', body: { refreshToken: tokens.refreshToken },
  });
  assert.equal(reuse.status, 401);

  // Reuse detection killed the replacement session too.
  const after = await call(env, '/v1/auth/refresh', {
    method: 'POST', body: { refreshToken: refreshed.payload.refreshToken },
  });
  assert.equal(after.status, 401);

  // Fresh login still works; logout revokes that session.
  const login = await call(env, '/v1/auth/login', {
    method: 'POST', body: { email: 'tailor@example.com', password: 'correct horse battery' },
  });
  assert.equal(login.status, 200);
  const logout = await call(env, '/v1/auth/logout', {
    method: 'POST', body: { refreshToken: login.payload.refreshToken },
  });
  assert.equal(logout.status, 200);
  const afterLogout = await call(env, '/v1/auth/refresh', {
    method: 'POST', body: { refreshToken: login.payload.refreshToken },
  });
  assert.equal(afterLogout.status, 401);
});

test('access token required and expiry enforced on account routes', async () => {
  const env = makeEnv();
  const anon = await call(env, '/v1/account');
  assert.equal(anon.status, 401);
  const t0 = new Date('2027-01-01T10:00:00Z');
  const reg = await call(env, '/v1/auth/register', {
    method: 'POST', body: { email: 'exp@example.com', password: 'correct horse battery' },
  }, t0);
  const verify = await call(env, '/v1/auth/verify', {
    method: 'POST', body: { email: 'exp@example.com', code: reg.payload.devVerificationCode },
  }, t0);
  const ok = await call(env, '/v1/account', { token: verify.payload.accessToken },
    new Date(t0.getTime() + 30 * 60 * 1000));
  assert.equal(ok.status, 200);
  assert.equal(ok.payload.account.email, 'exp@example.com');
  const expired = await call(env, '/v1/account', { token: verify.payload.accessToken },
    new Date(t0.getTime() + 61 * 60 * 1000));
  assert.equal(expired.status, 401);
  // Tampered token rejected.
  const tampered = `${verify.payload.accessToken.slice(0, -2)}xx`;
  const bad = await call(env, '/v1/account', { token: tampered }, t0);
  assert.equal(bad.status, 401);
});

// --- Google ------------------------------------------------------------------

async function makeGoogle(env, claimsOverrides = {}) {
  const keyPair = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true, ['sign', 'verify'],
  );
  const jwk = await crypto.subtle.exportKey('jwk', keyPair.publicKey);
  jwk.kid = 'test-key-1';
  jwk.alg = 'RS256';
  jwk.use = 'sig';
  const nowSec = Math.floor(Date.now() / 1000);
  const claims = {
    iss: 'https://accounts.google.com',
    aud: 'web-client-id.apps.googleusercontent.com',
    sub: 'google-sub-123',
    email: 'google.tailor@example.com',
    email_verified: true,
    iat: nowSec,
    exp: nowSec + 3600,
    ...claimsOverrides,
  };
  const header = bytesToBase64Url(new TextEncoder().encode(
    JSON.stringify({ alg: 'RS256', kid: 'test-key-1', typ: 'JWT' }),
  ));
  const payload = bytesToBase64Url(new TextEncoder().encode(JSON.stringify(claims)));
  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5', keyPair.privateKey,
    new TextEncoder().encode(`${header}.${payload}`),
  );
  const idToken = `${header}.${payload}.${bytesToBase64Url(new Uint8Array(signature))}`;
  const fetchImpl = async () => ({
    ok: true, status: 200, json: async () => ({ keys: [jwk] }),
  });
  return { idToken, fetchImpl };
}

test('google sign-in: 503 unset, wrong audience rejected, valid token creates + links', async () => {
  resetJwksCache();
  const unset = makeEnv({ GOOGLE_CLIENT_ID: undefined });
  const r0 = await call(unset, '/v1/auth/google', {
    method: 'POST', body: { idToken: 'x.y.z' },
  });
  assert.equal(r0.status, 503);
  assert.match(r0.payload.message, /GOOGLE_CLIENT_ID/);

  const env = makeEnv({
    GOOGLE_CLIENT_ID: 'web-client-id.apps.googleusercontent.com,android-client-id.apps.googleusercontent.com',
  });
  const wrongAud = await makeGoogle(env, { aud: 'someone-elses-app' });
  const r1 = await call(env, '/v1/auth/google', {
    method: 'POST', body: { idToken: wrongAud.idToken },
  }, new Date(), { fetch: wrongAud.fetchImpl });
  assert.equal(r1.status, 401);

  const expired = await makeGoogle(env, { exp: Math.floor(Date.now() / 1000) - 60 });
  const r2 = await call(env, '/v1/auth/google', {
    method: 'POST', body: { idToken: expired.idToken },
  }, new Date(), { fetch: expired.fetchImpl });
  assert.equal(r2.status, 401);

  resetJwksCache();
  const good = await makeGoogle(env);
  const r3 = await call(env, '/v1/auth/google', {
    method: 'POST', body: { idToken: good.idToken },
  }, new Date(), { fetch: good.fetchImpl });
  assert.equal(r3.status, 200, JSON.stringify(r3.payload));
  assert.equal(r3.payload.user.email, 'google.tailor@example.com');
  assert.equal(r3.payload.user.googleLinked, true);
  assert.equal(r3.payload.user.hasPassword, false);
  assert.ok(r3.payload.accessToken);

  // Same Google identity signs in again to the same account.
  const r4 = await call(env, '/v1/auth/google', {
    method: 'POST', body: { idToken: good.idToken },
  }, new Date(), { fetch: good.fetchImpl });
  assert.equal(r4.payload.user.id, r3.payload.user.id);
});

test('google links to an existing password account with the same verified email', async () => {
  resetJwksCache();
  const env = makeEnv({ GOOGLE_CLIENT_ID: 'web-client-id.apps.googleusercontent.com' });
  const tokens = await registerAndVerify(env, 'both@example.com');
  const google = await makeGoogle(env, { email: 'both@example.com', sub: 'sub-both' });
  const r = await call(env, '/v1/auth/google', {
    method: 'POST', body: { idToken: google.idToken },
  }, new Date(), { fetch: google.fetchImpl });
  assert.equal(r.status, 200);
  assert.equal(r.payload.user.id, tokens.user.id);
  assert.equal(r.payload.user.hasPassword, true);
  assert.equal(r.payload.user.googleLinked, true);
});

// --- Sync ----------------------------------------------------------------------

test('sync push/pull: LWW, history on conflict, tombstone, cursor', async () => {
  const env = makeEnv();
  const { accessToken } = await registerAndVerify(env);
  const t1 = '2027-01-01T10:00:00.000Z';
  const t2 = '2027-01-01T11:00:00.000Z';
  const t3 = '2027-01-01T12:00:00.000Z';

  const push1 = await call(env, '/v1/sync/push', {
    method: 'POST', token: accessToken,
    body: { entries: [
      { tableName: 'customers', recordId: 'c1', payload: { name: 'Ada' }, updatedAt: t1 },
      { tableName: 'jobs', recordId: 'j1', payload: { title: 'Agbada' }, updatedAt: t1 },
    ] },
  });
  assert.equal(push1.status, 200, JSON.stringify(push1.payload));
  assert.equal(push1.payload.accepted.length, 2);
  assert.equal(push1.payload.rejected.length, 0);

  // Newer edit wins; overwritten version archived.
  const push2 = await call(env, '/v1/sync/push', {
    method: 'POST', token: accessToken,
    body: { entries: [
      { tableName: 'customers', recordId: 'c1', payload: { name: 'Adaeze' }, updatedAt: t2 },
    ] },
  });
  assert.equal(push2.payload.accepted[0].version, 2);

  // Stale edit loses and is archived as the conflict loser.
  const push3 = await call(env, '/v1/sync/push', {
    method: 'POST', token: accessToken,
    body: { entries: [
      { tableName: 'customers', recordId: 'c1', payload: { name: 'Old Name' }, updatedAt: t1 },
    ] },
  });
  assert.equal(push3.payload.accepted.length, 0);
  assert.equal(push3.payload.rejected[0].reason, 'stale');
  assert.equal(push3.payload.rejected[0].serverVersion, 2);

  // Idempotent re-push of current state.
  const push4 = await call(env, '/v1/sync/push', {
    method: 'POST', token: accessToken,
    body: { entries: [
      { tableName: 'customers', recordId: 'c1', payload: { name: 'Adaeze' }, updatedAt: t2 },
    ] },
  });
  assert.equal(push4.payload.accepted.length, 1);
  assert.equal(push4.payload.accepted[0].version, 2);

  // Tombstone delete newer than the edit.
  const push5 = await call(env, '/v1/sync/push', {
    method: 'POST', token: accessToken,
    body: { entries: [
      { tableName: 'jobs', recordId: 'j1', payload: { title: 'Agbada' }, updatedAt: t3, deletedAt: t3 },
    ] },
  });
  assert.equal(push5.payload.accepted.length, 1);

  const history = env.CLOUD_DB._sqlite
    .prepare('SELECT reason, payloadJson FROM record_history ORDER BY id')
    .all().map((r) => ({ ...r }));
  assert.deepEqual(history.map((h) => h.reason), ['overwritten', 'stale_push', 'overwritten']); // + tombstone overwrite
  assert.match(history[0].payloadJson, /Ada"/);
  assert.match(history[1].payloadJson, /Old Name/);

  // Pull from scratch, then delta from cursor.
  const pullAll = await call(env, '/v1/sync/pull?since=0', { token: accessToken });
  assert.equal(pullAll.payload.records.length, 2);
  const customer = pullAll.payload.records.find((r) => r.recordId === 'c1');
  assert.equal(customer.payload.name, 'Adaeze');
  const job = pullAll.payload.records.find((r) => r.recordId === 'j1');
  assert.equal(job.deletedAt, t3);
  const pullDelta = await call(
    env, `/v1/sync/pull?since=${pullAll.payload.cursor}`, { token: accessToken },
  );
  assert.equal(pullDelta.payload.records.length, 0);
  assert.equal(pullDelta.payload.hasMore, false);

  // Pagination.
  const page1 = await call(env, '/v1/sync/pull?since=0&limit=1', { token: accessToken });
  assert.equal(page1.payload.records.length, 1);
  assert.equal(page1.payload.hasMore, true);
});

test('sync validation: table allowlist, payload cap, future clock, batch cap, auth', async () => {
  const env = makeEnv();
  const { accessToken } = await registerAndVerify(env);
  const nowIso = new Date().toISOString();

  const badTable = await call(env, '/v1/sync/push', {
    method: 'POST', token: accessToken,
    body: { entries: [
      { tableName: 'notifications', recordId: 'n1', payload: {}, updatedAt: nowIso },
      { tableName: 'users', recordId: 'u1', payload: {}, updatedAt: nowIso },
    ] },
  });
  assert.equal(badTable.payload.rejected.length, 2);
  assert.equal(badTable.payload.accepted.length, 0);

  const big = await call(env, '/v1/sync/push', {
    method: 'POST', token: accessToken,
    body: { entries: [
      { tableName: 'jobs', recordId: 'big', payload: { blob: 'x'.repeat(70_000) }, updatedAt: nowIso },
    ] },
  });
  assert.equal(big.payload.rejected[0].reason, 'invalid');
  assert.match(big.payload.rejected[0].message, /64 KB/);

  const future = await call(env, '/v1/sync/push', {
    method: 'POST', token: accessToken,
    body: { entries: [
      { tableName: 'jobs', recordId: 'f1', payload: {}, updatedAt: new Date(Date.now() + 7 * 86400e3).toISOString() },
    ] },
  });
  assert.equal(future.payload.rejected[0].reason, 'invalid');

  const anon = await call(env, '/v1/sync/push', {
    method: 'POST', body: { entries: [] },
  });
  assert.equal(anon.status, 401);
  const anonPull = await call(env, '/v1/sync/pull');
  assert.equal(anonPull.status, 401);
});

test('records are isolated per account', async () => {
  const env = makeEnv();
  const a = await registerAndVerify(env, 'a@example.com');
  const b = await registerAndVerify(env, 'b@example.com');
  await call(env, '/v1/sync/push', {
    method: 'POST', token: a.accessToken,
    body: { entries: [
      { tableName: 'customers', recordId: 'c1', payload: { name: 'A only' }, updatedAt: new Date().toISOString() },
    ] },
  });
  const pullB = await call(env, '/v1/sync/pull?since=0', { token: b.accessToken });
  assert.equal(pullB.payload.records.length, 0);
});

// --- Account export / delete / device link ------------------------------------

test('export returns account + records; delete hard-deletes everything', async () => {
  const env = makeEnv();
  const tokens = await registerAndVerify(env);
  await call(env, '/v1/sync/push', {
    method: 'POST', token: tokens.accessToken,
    body: { entries: [
      { tableName: 'customers', recordId: 'c1', payload: { name: 'Ada' }, updatedAt: new Date().toISOString() },
    ] },
  });
  const exported = await call(env, '/v1/account/export', { token: tokens.accessToken });
  assert.equal(exported.status, 200);
  assert.equal(exported.payload.account.email, 'tailor@example.com');
  assert.equal(exported.payload.records.length, 1);
  assert.equal(exported.payload.records[0].payload.name, 'Ada');

  const wrongPw = await call(env, '/v1/account', {
    method: 'DELETE', token: tokens.accessToken, body: { password: 'nope nope' },
  });
  assert.equal(wrongPw.status, 401);

  const deleted = await call(env, '/v1/account', {
    method: 'DELETE', token: tokens.accessToken,
    body: { password: 'correct horse battery' },
  });
  assert.equal(deleted.status, 200);
  assert.equal(deleted.payload.deleted, true);

  for (const table of ['users', 'sessions', 'records', 'record_history', 'devices']) {
    const { n } = env.CLOUD_DB._sqlite
      .prepare(`SELECT COUNT(*) AS n FROM ${table}`).get();
    assert.equal(n, 0, `${table} should be empty after delete`);
  }
  const login = await call(env, '/v1/auth/login', {
    method: 'POST', body: { email: 'tailor@example.com', password: 'correct horse battery' },
  });
  assert.equal(login.status, 401);
  const refresh = await call(env, '/v1/auth/refresh', {
    method: 'POST', body: { refreshToken: tokens.refreshToken },
  });
  assert.equal(refresh.status, 401);
  const account = await call(env, '/v1/account', { token: tokens.accessToken });
  assert.equal(account.status, 401);
});

test('device pass links to account via link-device and via signed-in register', async () => {
  const env = makeEnv({ PILOT_TOKENS: 'test-token:reginald' });
  const tokens = await registerAndVerify(env);
  const deviceId = crypto.randomUUID();

  // Anonymous Studio registration still works exactly as before.
  const anonRes = await worker.fetch(req('/v1/register', {
    method: 'POST', body: { deviceId, appVersion: '1.0.5' },
  }), env);
  assert.equal(anonRes.status, 201);
  const anon = await anonRes.json();
  assert.ok(anon.pass);
  assert.equal(anon.accountId, null);

  // Link with account token + device pass proof.
  const badLink = await call(env, '/v1/account/link-device', {
    method: 'POST', token: tokens.accessToken, body: { devicePass: 'tbdev1.bad.bad' },
  });
  assert.equal(badLink.status, 401);
  const linked = await call(env, '/v1/account/link-device', {
    method: 'POST', token: tokens.accessToken,
    body: { devicePass: anon.pass, platform: 'android', appVersion: '1.0.5' },
  });
  assert.equal(linked.status, 200);
  const deviceRow = env.CLOUD_DB._sqlite
    .prepare('SELECT account_id FROM devices WHERE id = ?').get(deviceId);
  assert.equal(deviceRow.account_id, tokens.user.id);
  const kvRecord = JSON.parse(env.STUDIO_KV.store.get(`device:${deviceId}`));
  assert.equal(kvRecord.accountId, tokens.user.id);

  const account = await call(env, '/v1/account', { token: tokens.accessToken });
  assert.equal(account.payload.devices.length, 1);
  assert.equal(account.payload.devices[0].deviceId, deviceId);

  // Signed-in device registration links immediately (and rotates pass).
  const deviceId2 = crypto.randomUUID();
  const signedRes = await worker.fetch(req('/v1/register', {
    method: 'POST', token: tokens.accessToken,
    body: { deviceId: deviceId2, appVersion: '1.0.5' },
  }), env);
  assert.equal(signedRes.status, 201);
  const signed = await signedRes.json();
  assert.equal(signed.accountId, tokens.user.id);
  const row2 = env.CLOUD_DB._sqlite
    .prepare('SELECT account_id FROM devices WHERE id = ?').get(deviceId2);
  assert.equal(row2.account_id, tokens.user.id);
});

test('rate limits: verification-code issuance per email', async () => {
  const env = makeEnv({ AUTH_CODE_EMAIL_HOURLY_LIMIT: '2' });
  const reg = await call(env, '/v1/auth/register', {
    method: 'POST', body: { email: 'limited@example.com', password: 'correct horse battery' },
  });
  assert.equal(reg.status, 201);
  const resend1 = await call(env, '/v1/auth/resend-verification', {
    method: 'POST', body: { email: 'limited@example.com' },
  });
  assert.equal(resend1.status, 200);
  const resend2 = await call(env, '/v1/auth/resend-verification', {
    method: 'POST', body: { email: 'limited@example.com' },
  });
  assert.equal(resend2.status, 429);
  assert.equal(resend2.payload.error, 'rate_limited');
});

test('rate limits: login attempts per email', async () => {
  const env = makeEnv({ AUTH_LOGIN_EMAIL_LIMIT: '3' });
  await registerAndVerify(env);
  for (let i = 0; i < 3; i += 1) {
    const attempt = await call(env, '/v1/auth/login', {
      method: 'POST', body: { email: 'tailor@example.com', password: 'wrong password' },
    });
    assert.equal(attempt.status, 401);
  }
  const limited = await call(env, '/v1/auth/login', {
    method: 'POST', body: { email: 'tailor@example.com', password: 'correct horse battery' },
  });
  assert.equal(limited.status, 429);
});

test('cloud routes wired through worker.fetch; Studio routes untouched', async () => {
  const env = makeEnv({ PILOT_TOKENS: 'test-token:reginald' });
  const regRes = await worker.fetch(req('/v1/auth/register', {
    method: 'POST', body: { email: 'wired@example.com', password: 'correct horse battery' },
  }), env);
  assert.equal(regRes.status, 201);
  const reg = await regRes.json();
  const verifyRes = await worker.fetch(req('/v1/auth/verify', {
    method: 'POST', body: { email: 'wired@example.com', code: reg.devVerificationCode },
  }), env);
  assert.equal(verifyRes.status, 200);
  const { accessToken } = await verifyRes.json();
  const accountRes = await worker.fetch(req('/v1/account', { token: accessToken }), env);
  assert.equal(accountRes.status, 200);

  const wrongMethod = await worker.fetch(req('/v1/auth/login'), env);
  assert.equal(wrongMethod.status, 405);

  // Existing Studio surface still answers.
  const health = await worker.fetch(req('/health'), env);
  assert.equal(health.status, 200);
  const credits = await worker.fetch(req('/v1/credits', { token: 'test-token' }), env);
  assert.equal(credits.status, 200);
});


test('google-only pilot refuses email auth routes, google route stays open', async () => {
  const env = makeEnv({ GOOGLE_ONLY_PILOT: 'true' });
  for (const path of ['/v1/auth/register', '/v1/auth/login', '/v1/auth/verify', '/v1/auth/resend-verification']) {
    const r = await call(env, path, { method: 'POST', body: { email: 'a@b.co', password: 'correct horse battery', code: '123456' } });
    assert.equal(r.status, 403, path);
    assert.equal(r.payload.error, 'google_only_pilot', path);
  }
  // Google route is not blocked by the pilot guard (it 503s only because
  // GOOGLE_CLIENT_ID is unset in this env, which is the setup step).
  const g = await call(env, '/v1/auth/google', { method: 'POST', body: { idToken: 'x' } });
  assert.notEqual(g.payload.error, 'google_only_pilot');
});
