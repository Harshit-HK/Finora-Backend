import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.DB_CLIENT = 'memory';
process.env.DEVELOPER_EMAILS = 'dev@finora.local';
process.env.JWT_ACCESS_SECRET = 'test-secret-minimum-32-characters-long-1234';

const { default: app } = await import('../src/app.js');

let server;
let baseUrl;

before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

test('health endpoint returns ok envelope with Cache-Control: no-store', async () => {
  const res = await fetch(`${baseUrl}/api/v1/health`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const body = await res.json();
  assert.equal(body.success, true);
  assert.equal(body.data.status, 'ok');
  assert.equal(body.data.service, 'finora-api');
});

test('auth registers, enforces no passwordHash leak, rotates refresh cookie, and logs out', async () => {
  const reg = await fetch(`${baseUrl}/api/v1/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Alice',
      email: 'alice@finora.local',
      password: 'StrongPassword123',
    }),
  });
  assert.equal(reg.status, 201);
  const regBody = await reg.json();
  assert.equal(regBody.success, true);
  assert.equal(regBody.data.user.isDeveloper, false);
  assert.equal('passwordHash' in regBody.data.user, false);

  const cookie1 = reg.headers.get('set-cookie');
  assert.ok(cookie1 && cookie1.includes('HttpOnly'));
  const cookieHeader1 = cookie1.split(';')[0];

  // Protected /me requires valid JWT
  const meBad = await fetch(`${baseUrl}/api/v1/auth/me`);
  assert.equal(meBad.status, 401);

  const meOk = await fetch(`${baseUrl}/api/v1/auth/me`, {
    headers: { Authorization: `Bearer ${regBody.data.accessToken}` },
  });
  assert.equal(meOk.status, 200);
  const meBody = await meOk.json();
  assert.equal(meBody.data.user.email, 'alice@finora.local');

  // Refresh rotates cookie
  const ref = await fetch(`${baseUrl}/api/v1/auth/refresh`, {
    method: 'POST',
    headers: { Cookie: cookieHeader1 },
  });
  assert.equal(ref.status, 200);
  const cookie2 = ref.headers.get('set-cookie').split(';')[0];

  // Old rotated cookie must fail
  const oldRef = await fetch(`${baseUrl}/api/v1/auth/refresh`, {
    method: 'POST',
    headers: { Cookie: cookieHeader1 },
  });
  assert.equal(oldRef.status, 401);

  // Logout revokes active refresh cookie
  const out = await fetch(`${baseUrl}/api/v1/auth/logout`, {
    method: 'POST',
    headers: { Cookie: cookie2 },
  });
  assert.equal(out.status, 200);

  const afterOut = await fetch(`${baseUrl}/api/v1/auth/refresh`, {
    method: 'POST',
    headers: { Cookie: cookie2 },
  });
  assert.equal(afterOut.status, 401);
});

test('developer analytics rejects normal users (403) and non-allowlisted payloads (400)', async () => {
  // Normal user login
  const aliceLogin = await fetch(`${baseUrl}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'alice@finora.local', password: 'StrongPassword123' }),
  });
  const aliceToken = (await aliceLogin.json()).data.accessToken;

  // Normal user can emit allowlisted feature usage event
  const evOk = await fetch(`${baseUrl}/api/v1/analytics/event`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${aliceToken}`,
    },
    body: JSON.stringify({ featureKey: 'page:overview', surface: 'bento-glass', mode: 'dark' }),
  });
  assert.equal(evOk.status, 202);

  // Reject unsafe / arbitrary key
  const evBad = await fetch(`${baseUrl}/api/v1/analytics/event`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${aliceToken}`,
    },
    body: JSON.stringify({ featureKey: 'salary:125000' }),
  });
  assert.equal(evBad.status, 400);

  // Normal user blocked from reading summary!
  const denied = await fetch(`${baseUrl}/api/v1/analytics/summary`, {
    headers: { Authorization: `Bearer ${aliceToken}` },
  });
  assert.equal(denied.status, 403);

  // Developer account allowed
  const devReg = await fetch(`${baseUrl}/api/v1/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Harry Dev',
      email: 'dev@finora.local',
      password: 'DevPassword123',
    }),
  });
  const devBody = await devReg.json();
  assert.equal(devBody.data.user.isDeveloper, true);

  const allowed = await fetch(`${baseUrl}/api/v1/analytics/summary`, {
    headers: { Authorization: `Bearer ${devBody.data.accessToken}` },
  });
  assert.equal(allowed.status, 200);
  const summary = await allowed.json();
  assert.equal(summary.data.totalEvents, 1);
  assert.equal(summary.data.features[0].featureKey, 'page:overview');
});
