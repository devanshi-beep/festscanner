import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { connectDB, disconnectDB } from '../src/config/db.js';

const TEST_DB_URI = 'mongodb://127.0.0.1:27017/fest_checkin_phase2_test';

let server;
let baseUrl;

test.before(async () => {
  await connectDB(TEST_DB_URI);
  await mongoose.connection.dropDatabase();
  const app = createApp();
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  await mongoose.connection.dropDatabase();
  await disconnectDB();
});

test('Auth end-to-end: register forces student role, login, refresh rotation, /me, logout', async () => {
  // 1. Register (even if attacker sends role: 'admin', Zod strips it and controller forces 'student')
  const regRes = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Aarav Sharma',
      email: 'aarav@college.edu',
      password: 'Password123!',
      studentId: 'CS2026-001',
      department: 'CSE',
      role: 'admin',
    }),
  });
  assert.equal(regRes.status, 201);
  const regJson = await regRes.json();
  assert.equal(regJson.success, true);
  assert.equal(regJson.data.user.role, 'attendee');
  assert.equal(regJson.data.user.passwordHash, undefined);

  // Extract refresh cookie
  const rawSetCookie = regRes.headers.get('set-cookie');
  assert.ok(rawSetCookie && rawSetCookie.includes('fest_refresh_token='));
  const cookiePair = rawSetCookie.split(';')[0];

  // 2. Access /api/auth/me with accessToken
  const meRes = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Authorization: `Bearer ${regJson.data.accessToken}` },
  });
  assert.equal(meRes.status, 200);
  const meJson = await meRes.json();
  assert.equal(meJson.data.user.email, 'aarav@college.edu');

  // 3. Refresh token rotates cookie and returns new accessToken
  const refreshRes = await fetch(`${baseUrl}/api/auth/refresh`, {
    method: 'POST',
    headers: { Cookie: cookiePair },
  });
  assert.equal(refreshRes.status, 200);
  const refreshJson = await refreshRes.json();
  assert.ok(refreshJson.data.accessToken);
  const newCookiePair = refreshRes.headers.get('set-cookie').split(';')[0];

  // 4. Reusing old refresh token triggers reuse detection (401)
  const reuseRes = await fetch(`${baseUrl}/api/auth/refresh`, {
    method: 'POST',
    headers: { Cookie: cookiePair },
  });
  assert.equal(reuseRes.status, 401);
  const reuseJson = await reuseRes.json();
  assert.equal(reuseJson.code, 'REFRESH_REUSE_DETECTED');

  // 5. Fresh login works and logout clears session
  const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'aarav@college.edu', password: 'Password123!' }),
  });
  assert.equal(loginRes.status, 200);
  const loginCookie = loginRes.headers.get('set-cookie').split(';')[0];

  const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
    method: 'POST',
    headers: { Cookie: loginCookie || newCookiePair },
  });
  assert.equal(logoutRes.status, 200);
});
