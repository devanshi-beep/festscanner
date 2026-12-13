import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { getQrKeyPair } from '../src/config/crypto.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { env } from '../src/config/env.js';

const TEST_DB_URI = 'mongodb://127.0.0.1:27017/fest_checkin_phase8_test';

let server;
let baseUrl;

async function api(path, { method = 'GET', token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const contentType = res.headers.get('content-type') || '';
  const text = await res.text();
  if (contentType.includes('text/csv')) {
    return { status: res.status, contentType, text };
  }

  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, contentType, json };
}

function percentile(sortedNums, pct) {
  if (!sortedNums.length) return 0;
  const idx = Math.min(sortedNums.length - 1, Math.floor((pct / 100) * sortedNums.length));
  return Number(sortedNums[idx].toFixed(2));
}

test.before(async () => {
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
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
  await mongoose.connection.dropDatabase();
  await disconnectDB();
});

test('Phase 8: 5-category multi-event isolation, full security audit & real scan latency benchmark', async () => {
  // 1. Two independent organizers
  const [orgARes, orgBRes] = await Promise.all([
    api('/api/auth/register-organizer', {
      method: 'POST',
      body: {
        name: 'Phase 8 Org A',
        email: 'phase8a@events.io',
        password: 'Password123!',
        organizationName: 'Universal Live Group',
      },
    }),
    api('/api/auth/register-organizer', {
      method: 'POST',
      body: {
        name: 'Phase 8 Org B',
        email: 'phase8b@events.io',
        password: 'Password123!',
        organizationName: 'Rival Productions',
      },
    }),
  ]);
  assert.equal(orgARes.status, 201);
  assert.equal(orgBRes.status, 201);
  const orgAToken = orgARes.json.data.accessToken;
  const orgBToken = orgBRes.json.data.accessToken;
  const orgAId = orgARes.json.data.organization._id;

  // 2. Create 5 distinct event categories under Org A (plus an arbitrary 'other' category)
  const categories = [
    { category: 'college_fest', name: 'Campus Horizon Fest', venue: 'Main Quad' },
    { category: 'concert', name: 'Neon Resonance Concert', venue: 'City Bowl' },
    { category: 'live_performance', name: 'Standup & Theatre Night', venue: 'Blackbox Stage' },
    { category: 'workshop', name: 'Full-Stack Security Workshop', venue: 'Lab 204' },
    { category: 'private_party', name: 'Founders Private Reception', venue: 'Penthouse Terrace' },
  ];

  const now = Date.now();
  const createdEvents = [];
  for (const item of categories) {
    const res = await api('/api/events', {
      method: 'POST',
      token: orgAToken,
      body: {
        organizationId: orgAId,
        name: item.name,
        category: item.category,
        venue: item.venue,
        startTime: new Date(now + 3600_000).toISOString(),
        endTime: new Date(now + 72 * 3600_000).toISOString(),
        registrationEnd: new Date(now + 48 * 3600_000).toISOString(),
        capacity: 150,
        gates: ['Entry Gate 1'],
      },
    });
    assert.equal(res.status, 201);
    createdEvents.push(res.json.data);
  }

  // Assign volunteer specifically to Event 0 ONLY
  const volRes = await api(`/api/events/${createdEvents[0].event._id}/volunteers`, {
    method: 'POST',
    token: orgAToken,
    body: {
      name: 'QA Volunteer',
      email: 'qavol8@events.io',
      password: 'Volunteer123!',
      assignedGates: [createdEvents[0].gates[0]._id],
    },
  });
  assert.equal(volRes.status, 201);

  const volLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'qavol8@events.io', password: 'Volunteer123!', portalRole: 'volunteer' },
  });
  const volToken = volLogin.json.data.accessToken;

  // Register 1 attendee on each of the 5 events -> independent tickets
  const categoryTickets = [];
  let attendeeToken = '';
  for (let i = 0; i < createdEvents.length; i += 1) {
    const ev = createdEvents[i].event;
    const reg = await api(`/api/registrations/events/${ev._id}`, {
      method: 'POST',
      body: {
        name: `Guest Cat ${i + 1}`,
        email: `catguest${i + 1}@example.com`,
        password: 'Password123!',
      },
    });
    assert.equal(reg.status, 201);
    categoryTickets.push(reg.json.data.ticket);
    if (i === 0) attendeeToken = reg.json.data.session?.accessToken || '';
  }
  assert.ok(attendeeToken, 'Expected attendee access token from registration');

  // Verify cross-event ticket scan from Event 1 rejected at Event 0
  const crossScan = await api('/api/checkin/scan', {
    method: 'POST',
    token: volToken,
    body: {
      eventId: createdEvents[0].event._id,
      gateId: createdEvents[0].gates[0]._id,
      qrToken: categoryTickets[1].qrToken,
    },
  });
  assert.equal(crossScan.status, 403);
  assert.equal(crossScan.json.data.result, 'rejected_wrong_event');

  // Verify volunteer assigned ONLY to Event 0 cannot scan or view Event 1
  const volWrongEvent = await api('/api/checkin/scan', {
    method: 'POST',
    token: volToken,
    body: {
      eventId: createdEvents[1].event._id,
      gateId: createdEvents[1].gates[0]._id,
      qrToken: categoryTickets[1].qrToken,
    },
  });
  assert.equal(volWrongEvent.status, 403);

  // 3. Security Audit Checks
  // 3a. NoSQL operator injection attempt stripped & rejected
  const nosqlRes = await api('/api/auth/login', {
    method: 'POST',
    body: { email: { $ne: '' }, password: { $gt: '' } },
  });
  assert.equal(nosqlRes.status, 400);

  // 3b. Forged, expired, and malformed JWT rejection
  const forgedJwt = jwt.sign({ sub: '64f000000000000000000001', role: 'admin' }, 'wrong-secret', {
    expiresIn: '1h',
  });
  const expiredJwt = jwt.sign(
    { sub: '64f000000000000000000001', role: 'admin' },
    env.JWT_ACCESS_SECRET,
    { expiresIn: '-10s' }
  );
  assert.equal((await api('/api/events/my')).status, 401);
  assert.equal((await api('/api/events/my', { token: 'invalid.jwt.token' })).status, 401);
  assert.equal((await api('/api/events/my', { token: forgedJwt })).status, 401);
  assert.equal((await api('/api/events/my', { token: expiredJwt })).status, 401);

  // 3c. RBAC & Cross-Organization Data Leakage Protection
  assert.equal((await api('/api/events/my', { token: attendeeToken })).status, 403);
  assert.equal(
    (
      await api(`/api/events/${createdEvents[0].event._id}/analytics`, {
        token: volToken,
      })
    ).status,
    403
  );
  assert.equal(
    (
      await api(`/api/events/${createdEvents[0].event._id}/reports/export?type=registrations`, {
        token: orgBToken,
      })
    ).status,
    403
  );
  assert.equal(
    (
      await api(`/api/events/${createdEvents[0].event._id}/registrations`, {
        token: orgBToken,
      })
    ).status,
    403
  );

  // 3d. Fabricated QR rejection
  const forgedQr = await api('/api/checkin/scan', {
    method: 'POST',
    token: volToken,
    body: {
      eventId: createdEvents[0].event._id,
      gateId: createdEvents[0].gates[0]._id,
      qrToken: 'ZmFrZVBheWxvYWQ.ZmFrZVNpZ25hdHVyZQ',
    },
  });
  assert.equal(forgedQr.status, 400);
  assert.equal(forgedQr.json.data.result, 'rejected_invalid');

  // 4. Performance Benchmark: register 30 tickets on Event 0 and time 30 sequential online check-ins
  const perfTickets = [];
  for (let i = 0; i < 30; i += 1) {
    const r = await api(`/api/registrations/events/${createdEvents[0].event._id}`, {
      method: 'POST',
      body: {
        name: `Perf Guest ${i + 1}`,
        email: `perf${i + 1}@example.com`,
        password: 'Password123!',
      },
    });
    assert.equal(r.status, 201);
    perfTickets.push(r.json.data.ticket);
  }

  const scanLatenciesMs = [];
  for (const t of perfTickets) {
    const start = performance.now();
    const res = await api('/api/checkin/scan', {
      method: 'POST',
      token: volToken,
      body: {
        eventId: createdEvents[0].event._id,
        gateId: createdEvents[0].gates[0]._id,
        qrToken: t.qrToken,
      },
    });
    const elapsed = performance.now() - start;
    assert.equal(res.status, 200);
    assert.equal(res.json.data.approved, true);
    scanLatenciesMs.push(elapsed);
  }

  const analyticsStart = performance.now();
  const analyticsRes = await api(`/api/events/${createdEvents[0].event._id}/analytics`, {
    token: orgAToken,
  });
  const analyticsMs = performance.now() - analyticsStart;
  assert.equal(analyticsRes.status, 200);
  assert.equal(analyticsRes.json.data.summary.uniqueAdmittedTickets, 30);

  // Verify Event 4 analytics remain completely unaffected
  const ev4Analytics = await api(`/api/events/${createdEvents[4].event._id}/analytics`, {
    token: orgAToken,
  });
  assert.equal(ev4Analytics.json.data.summary.totalRegistrations, 1);
  assert.equal(ev4Analytics.json.data.summary.uniqueAdmittedTickets, 0);

  const sorted = [...scanLatenciesMs].sort((a, b) => a - b);
  const p50 = percentile(sorted, 50);
  const p95 = percentile(sorted, 95);
  const max = Number(sorted[sorted.length - 1].toFixed(2));
  const avg = Number((sorted.reduce((s, n) => s + n, 0) / sorted.length).toFixed(2));

  console.log(
    `[PERF] 30 sequential online QR scans -> avg=${avg}ms p50=${p50}ms p95=${p95}ms max=${max}ms | analytics=${analyticsMs.toFixed(2)}ms`
  );
  assert.ok(p95 < 1000, `Expected online scan p95 < 1000ms, got ${p95}ms`);
});
