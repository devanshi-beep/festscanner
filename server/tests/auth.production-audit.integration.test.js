import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { getQrKeyPair } from '../src/config/crypto.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { Gate } from '../src/models/Gate.js';
import { User } from '../src/models/User.js';

const TEST_DB_URI = 'mongodb://127.0.0.1:27017/fest_checkin_auth_prod_audit_test';

let server;
let baseUrl;

function extractCookieValue(setCookies, name = 'fest_refresh_token') {
  for (const header of setCookies) {
    if (!header) continue;
    const match = header.match(new RegExp(`${name}=([^;]*)`));
    if (match) return { raw: header, value: match[1] };
  }
  return null;
}

async function api(path, { method = 'GET', token, cookie, origin, forwardedProto, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (cookie) headers.Cookie = cookie;
  if (origin) headers.Origin = origin;
  if (forwardedProto) headers['X-Forwarded-Proto'] = forwardedProto;

  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }

  const setCookies =
    typeof res.headers.getSetCookie === 'function'
      ? res.headers.getSetCookie()
      : res.headers.get('set-cookie')
        ? [res.headers.get('set-cookie')]
        : [];

  return {
    status: res.status,
    headers: res.headers,
    json,
    setCookies,
  };
}

test.before(async () => {
  process.env.NODE_ENV = 'test';
  // Include trailing slash to verify CORS origin normalization for https://festscanner.vercel.app
  env.CLIENT_ORIGIN = 'https://festscanner.vercel.app/,http://localhost:5173';
  getQrKeyPair();
  await connectDB(TEST_DB_URI);
  await mongoose.connection.dropDatabase();

  const app = createApp();
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  await mongoose.connection.dropDatabase();
  await disconnectDB();
});

test('Production auth audit: CORS, cross-site cookies, missing/invalid/expired/revoked refresh, and all roles', async () => {
  const prodOrigin = 'https://festscanner.vercel.app';

  // 1. Missing refresh cookie -> 401 REFRESH_MISSING + valid CORS credentials headers
  const missingRes = await api('/api/auth/refresh', {
    method: 'POST',
    origin: prodOrigin,
    forwardedProto: 'https',
  });
  assert.equal(missingRes.status, 401);
  assert.equal(missingRes.json.code, 'REFRESH_MISSING');
  assert.equal(missingRes.headers.get('access-control-allow-origin'), prodOrigin);
  assert.equal(missingRes.headers.get('access-control-allow-credentials'), 'true');

  // 2. Organizer registration under HTTPS proxy -> issues Secure; HttpOnly; SameSite=None; Path=/api/auth cookie (no Domain)
  const orgReg = await api('/api/auth/register-organizer', {
    method: 'POST',
    origin: prodOrigin,
    forwardedProto: 'https',
    body: {
      name: 'Audit Organizer',
      email: 'audit.org@example.com',
      password: 'AuditOrg#2026',
      organizationName: 'Audit Events Co',
    },
  });
  assert.equal(orgReg.status, 201);
  assert.equal(orgReg.headers.get('access-control-allow-origin'), prodOrigin);
  assert.equal(orgReg.headers.get('access-control-allow-credentials'), 'true');
  const orgCookie = extractCookieValue(orgReg.setCookies);
  assert.ok(orgCookie && orgCookie.value.length > 20);
  assert.match(orgCookie.raw, /HttpOnly/i);
  assert.match(orgCookie.raw, /Secure/i);
  assert.match(orgCookie.raw, /SameSite=None/i);
  assert.match(orgCookie.raw, /Path=\/api\/auth/i);
  assert.equal(/Domain=/i.test(orgCookie.raw), false, 'Must not set explicit cookie Domain');

  // 3. Valid refresh cookie -> restores session + rotates refresh token + sets new cookie
  const orgRefresh = await api('/api/auth/refresh', {
    method: 'POST',
    origin: prodOrigin,
    forwardedProto: 'https',
    cookie: `fest_refresh_token=${orgCookie.value}`,
  });
  assert.equal(orgRefresh.status, 200);
  assert.ok(orgRefresh.json.data.accessToken);
  const orgRotatedCookie = extractCookieValue(orgRefresh.setCookies);
  assert.ok(orgRotatedCookie && orgRotatedCookie.value !== orgCookie.value);

  // Old rotated-away refresh token reuse -> 401 REFRESH_REUSE_DETECTED + revokes session + clears cookie with Secure & SameSite=None
  const reuseRes = await api('/api/auth/refresh', {
    method: 'POST',
    origin: prodOrigin,
    forwardedProto: 'https',
    cookie: `fest_refresh_token=${orgCookie.value}`,
  });
  assert.equal(reuseRes.status, 401);
  assert.equal(reuseRes.json.code, 'REFRESH_REUSE_DETECTED');
  const reuseClear = extractCookieValue(reuseRes.setCookies);
  assert.ok(reuseClear);
  assert.equal(reuseClear.value, '');
  assert.match(reuseClear.raw, /Secure/i);
  assert.match(reuseClear.raw, /SameSite=None/i);
  assert.match(reuseClear.raw, /HttpOnly/i);
  assert.match(reuseClear.raw, /Path=\/api\/auth/i);

  // Previously valid rotated token is now also revoked in DB
  const afterReuseAttempt = await api('/api/auth/refresh', {
    method: 'POST',
    origin: prodOrigin,
    forwardedProto: 'https',
    cookie: `fest_refresh_token=${orgRotatedCookie.value}`,
  });
  assert.equal(afterReuseAttempt.status, 401);
  assert.equal(afterReuseAttempt.json.code, 'SESSION_REVOKED');

  // 4. Re-login organizer, verify /me & logout clears cookie with exact Secure; HttpOnly; SameSite=None attributes
  const orgLogin = await api('/api/auth/login', {
    method: 'POST',
    origin: prodOrigin,
    forwardedProto: 'https',
    body: {
      email: 'audit.org@example.com',
      password: 'AuditOrg#2026',
      portalRole: 'admin',
    },
  });
  assert.equal(orgLogin.status, 200);
  const orgAccessToken = orgLogin.json.data.accessToken;
  const orgLoginCookie = extractCookieValue(orgLogin.setCookies);
  assert.ok(orgLoginCookie?.value);

  const orgMe = await api('/api/auth/me', { token: orgAccessToken });
  assert.equal(orgMe.status, 200);
  assert.equal(orgMe.json.data.user.role, 'organizer');

  // Create published event + gate + volunteer for volunteer tests before logging out organizer
  const now = Date.now();
  const evtRes = await api('/api/events', {
    method: 'POST',
    token: orgAccessToken,
    body: {
      organizationId: orgReg.json.data.organization._id,
      name: 'Audit Live Event',
      category: 'Conference',
      venue: 'Auditorium',
      startTime: new Date(now + 3600_000).toISOString(),
      endTime: new Date(now + 24 * 3600_000).toISOString(),
      registrationEnd: new Date(now + 12 * 3600_000).toISOString(),
      capacity: 50,
      status: 'published',
      gates: ['Main Gate'],
    },
  });
  assert.equal(evtRes.status, 201);
  const eventId = evtRes.json.data.event._id;
  const [mainGate] = await Gate.find({ eventId });

  const volCreateRes = await api(`/api/events/${eventId}/volunteers`, {
    method: 'POST',
    token: orgAccessToken,
    body: {
      name: 'Audit Volunteer',
      email: 'audit.vol@example.com',
      password: 'AuditVol#2026',
      assignedGates: [mainGate._id],
    },
  });
  assert.equal(volCreateRes.status, 201);

  const orgLogout = await api('/api/auth/logout', {
    method: 'POST',
    origin: prodOrigin,
    forwardedProto: 'https',
    cookie: `fest_refresh_token=${orgLoginCookie.value}`,
  });
  assert.equal(orgLogout.status, 200);
  const orgClearCookie = extractCookieValue(orgLogout.setCookies);
  assert.ok(orgClearCookie);
  assert.equal(orgClearCookie.value, '');
  assert.match(orgClearCookie.raw, /HttpOnly/i);
  assert.match(orgClearCookie.raw, /Secure/i);
  assert.match(orgClearCookie.raw, /SameSite=None/i);
  assert.match(orgClearCookie.raw, /Path=\/api\/auth/i);

  // 5. Invalid & expired refresh cookies -> 401 REFRESH_INVALID + clears cookie
  const invalidRefresh = await api('/api/auth/refresh', {
    method: 'POST',
    origin: prodOrigin,
    forwardedProto: 'https',
    cookie: 'fest_refresh_token=not.a.valid.jwt',
  });
  assert.equal(invalidRefresh.status, 401);
  assert.equal(invalidRefresh.json.code, 'REFRESH_INVALID');
  assert.equal(extractCookieValue(invalidRefresh.setCookies)?.value, '');

  const expiredRefreshJwt = jwt.sign(
    { sub: orgReg.json.data.user._id, type: 'refresh', jti: 'expired-jti' },
    env.JWT_REFRESH_SECRET,
    { expiresIn: -10 }
  );
  const expiredRefresh = await api('/api/auth/refresh', {
    method: 'POST',
    origin: prodOrigin,
    forwardedProto: 'https',
    cookie: `fest_refresh_token=${expiredRefreshJwt}`,
  });
  assert.equal(expiredRefresh.status, 401);
  assert.equal(expiredRefresh.json.code, 'REFRESH_INVALID');
  assert.equal(extractCookieValue(expiredRefresh.setCookies)?.value, '');

  // 6. Attendee registration, login, refresh, expired access token recovery, logout
  const attReg = await api('/api/auth/register', {
    method: 'POST',
    origin: prodOrigin,
    forwardedProto: 'https',
    body: {
      name: 'Audit Attendee',
      email: 'audit.att@example.com',
      password: 'AuditAtt#2026',
    },
  });
  assert.equal(attReg.status, 201);
  const attCookie = extractCookieValue(attReg.setCookies);
  assert.ok(attCookie?.value);

  // Simulate expired access token -> /me returns 401 -> client refreshes -> /me succeeds
  const expiredAccess = jwt.sign(
    { sub: attReg.json.data.user._id, role: 'attendee' },
    env.JWT_ACCESS_SECRET,
    { expiresIn: -5 }
  );
  const expiredMe = await api('/api/auth/me', { token: expiredAccess });
  assert.equal(expiredMe.status, 401);

  const attRefresh = await api('/api/auth/refresh', {
    method: 'POST',
    origin: prodOrigin,
    forwardedProto: 'https',
    cookie: `fest_refresh_token=${attCookie.value}`,
  });
  assert.equal(attRefresh.status, 200);
  const freshAttMe = await api('/api/auth/me', { token: attRefresh.json.data.accessToken });
  assert.equal(freshAttMe.status, 200);
  assert.equal(freshAttMe.json.data.user.role, 'attendee');

  const attLogout = await api('/api/auth/logout', {
    method: 'POST',
    cookie: `fest_refresh_token=${extractCookieValue(attRefresh.setCookies).value}`,
  });
  assert.equal(attLogout.status, 200);

  // 7. Volunteer login with organizer-created credentials, refresh, protected access, logout
  const volLogin = await api('/api/auth/login', {
    method: 'POST',
    origin: prodOrigin,
    forwardedProto: 'https',
    body: {
      email: 'audit.vol@example.com',
      password: 'AuditVol#2026',
      portalRole: 'volunteer',
    },
  });
  assert.equal(volLogin.status, 200);
  const volCookie = extractCookieValue(volLogin.setCookies);
  assert.ok(volCookie?.value);

  const volRefresh = await api('/api/auth/refresh', {
    method: 'POST',
    origin: prodOrigin,
    forwardedProto: 'https',
    cookie: `fest_refresh_token=${volCookie.value}`,
  });
  assert.equal(volRefresh.status, 200);
  const volMe = await api('/api/auth/me', { token: volRefresh.json.data.accessToken });
  assert.equal(volMe.status, 200);
  assert.equal(volMe.json.data.user.role, 'volunteer');
  assert.equal(volMe.json.data.assignments.length, 1);

  const volLogout = await api('/api/auth/logout', {
    method: 'POST',
    cookie: `fest_refresh_token=${extractCookieValue(volRefresh.setCookies).value}`,
  });
  assert.equal(volLogout.status, 200);

  // 8. Admin role login & protected access
  const adminHash = await User.hashPassword('AuditAdmin#2026');
  await User.create({
    name: 'Platform Admin',
    email: 'audit.admin@example.com',
    passwordHash: adminHash,
    role: 'admin',
    accountStatus: 'active',
    isActive: true,
  });
  const adminLogin = await api('/api/auth/login', {
    method: 'POST',
    origin: prodOrigin,
    forwardedProto: 'https',
    body: {
      email: 'audit.admin@example.com',
      password: 'AuditAdmin#2026',
      portalRole: 'admin',
    },
  });
  assert.equal(adminLogin.status, 200);
  const adminMe = await api('/api/auth/me', { token: adminLogin.json.data.accessToken });
  assert.equal(adminMe.status, 200);
  assert.equal(adminMe.json.data.user.role, 'admin');
});
