import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { generateEd25519KeyPairBase64, signData, verifyData } from '../src/config/crypto.js';
import { hashToken, signAccessToken, signRefreshToken, verifyAccessToken, verifyRefreshToken } from '../src/utils/jwt.js';
import { sanitizeRequest } from '../src/middleware/sanitize.js';
import { requireRole } from '../src/middleware/rbac.js';
import { createApp } from '../src/app.js';

test('Ed25519 signing and tamper detection', () => {
  const pair = generateEd25519KeyPairBase64();
  assert.ok(pair.privateKeyBase64.length > 20);
  assert.ok(pair.publicKeyBase64.length > 20);

  const payload = Buffer.from(JSON.stringify({ v: 1, tid: 'FST-1234', eid: 'evt1' })).toString('base64url');
  const signature = signData(payload);

  assert.equal(verifyData(payload, signature), true);
  assert.equal(verifyData(`${payload}tamper`, signature), false);
  assert.equal(verifyData(payload, `${signature}x`), false);
});

test('JWT access and refresh token lifecycle', () => {
  const fakeUser = { _id: '675a1c000000000000000001', role: 'student' };
  const access = signAccessToken(fakeUser);
  const refresh = signRefreshToken(fakeUser);

  const accessPayload = verifyAccessToken(access);
  const refreshPayload = verifyRefreshToken(refresh);

  assert.equal(accessPayload.sub, fakeUser._id);
  assert.equal(accessPayload.role, 'student');
  assert.equal(refreshPayload.sub, fakeUser._id);
  assert.equal(refreshPayload.type, 'refresh');
  assert.equal(hashToken(refresh).length, 64);
});

test('sanitizeRequest strips MongoDB operator and dotted keys', () => {
  const req = {
    body: { email: 'test@college.edu', $gt: '', nested: { 'a.b': 1, $ne: 'x', ok: 'yes' } },
    query: { $where: '1==1', page: '1' },
    params: { id: '123' },
  };
  let nextCalled = false;
  sanitizeRequest(req, {}, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, true);
  assert.deepEqual(req.body, { email: 'test@college.edu', nested: { ok: 'yes' } });
  assert.deepEqual(req.query, { page: '1' });
});

test('requireRole enforces RBAC permissions', () => {
  const guard = requireRole('admin', 'volunteer');
  let errCaptured = null;

  guard({ user: { role: 'student' } }, {}, (err) => {
    errCaptured = err;
  });
  assert.equal(errCaptured?.statusCode, 403);
  assert.equal(errCaptured?.code, 'FORBIDDEN');

  errCaptured = null;
  guard({ user: { role: 'volunteer' } }, {}, (err) => {
    errCaptured = err;
  });
  assert.equal(errCaptured, undefined);
});

test('Express app health check and auth validation without DB hit', async () => {
  const app = createApp();
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = await healthRes.json();
    assert.equal(healthJson.success, true);
    assert.equal(healthJson.service, 'fest-checkin-api');

    const badRegisterRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'A', email: 'not-an-email', password: '123' }),
    });
    assert.equal(badRegisterRes.status, 400);
    const badRegisterJson = await badRegisterRes.json();
    assert.equal(badRegisterJson.code, 'VALIDATION_ERROR');

    const unauthMeRes = await fetch(`${baseUrl}/api/auth/me`);
    assert.equal(unauthMeRes.status, 401);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
