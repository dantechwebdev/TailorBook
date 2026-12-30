// Smoke tests for the AI gateway: boots the real Express app on an
// ephemeral port with dummy (non-secret) auth config and checks the
// health endpoint plus the unauthenticated relay rejection.
// Run via `npm test` in server/ (builds first, then node --test).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.AUTH_JWKS_URL = 'https://example.invalid/.well-known/jwks.json';
process.env.AUTH_ISSUER = 'https://example.invalid/';
process.env.AUTH_AUDIENCE = 'tailorbook-test';

const { app } = await import('../dist/app.js');

let server;
let base;

before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

test('GET /health returns ok', async () => {
  const res = await fetch(`${base}/health`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.status, 'ok');
  assert.equal(body.service, 'tailorbook-ai-gateway');
  assert.ok(res.headers.get('x-request-id'));
});

test('POST /v1/ai/relay without a token is rejected 401 AUTH_REQUIRED', async () => {
  const res = await fetch(`${base}/v1/ai/relay`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ task: 'chat', prompt: 'hello' }),
  });
  assert.equal(res.status, 401);
  const body = await res.json();
  assert.equal(body.error.code, 'AUTH_REQUIRED');
});
