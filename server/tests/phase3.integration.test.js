import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { getQrKeyPair } from '../src/config/crypto.js';
import { connectDB, disconnectDB } from '../src/config/db.js';

const TEST_DB_URI = 'mongodb://127.0.0.1:27017/fest_checkin_phase3_test';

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
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, json };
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
    await new Promise((resolve) => server.close(resolve));
  }
  await mongoose.connection.dropDatabase();
  await disconnectDB();
});

test('Phase 3 E2E: Multi-org isolation, atomic capacity, Ed25519 QR check-in concurrency & offline sync', async () => {
  // 1. Register Organizer A (creates Org A) & Organizer B (creates Org B)
  const orgARes = await api('/api/auth/register-organizer', {
    method: 'POST',
    body: {
      name: 'Organizer Alpha',
      email: 'alpha@events.org',
      password: 'Password123!',
      organizationName: 'Alpha University',
    },
  });
  assert.equal(orgARes.status, 201);
  const tokenA = orgARes.json.data.accessToken;
  const orgAId = orgARes.json.data.organization._id;

  const orgBRes = await api('/api/auth/register-organizer', {
    method: 'POST',
    body: {
      name: 'Organizer Beta',
      email: 'beta@concerts.org',
      password: 'Password123!',
      organizationName: 'Beta Live Shows',
    },
  });
  assert.equal(orgBRes.status, 201);
  const tokenB = orgBRes.json.data.accessToken;
  const orgBId = orgBRes.json.data.organization._id;

  // 2. Organizer A creates 2 independent events under Org A (Event 1 & Event 2)
  const now = Date.now();
  const evt1Res = await api('/api/events', {
    method: 'POST',
    token: tokenA,
    body: {
      organizationId: orgAId,
      name: 'Alpha College Fest',
      category: 'college_fest',
      venue: 'Main Grounds',
      startTime: new Date(now + 3600_000).toISOString(),
      endTime: new Date(now + 86400_000).toISOString(),
      registrationEnd: new Date(now + 43200_000).toISOString(),
      capacity: 100,
      gates: ['Gate A', 'Gate B'],
      customFields: [{ key: 'tshirt', label: 'T-Shirt Size', type: 'text', required: true }],
    },
  });
  assert.equal(evt1Res.status, 201);
  const evt1Id = evt1Res.json.data.event._id;
  const gateAId = evt1Res.json.data.gates[0]._id;
  const gateBId = evt1Res.json.data.gates[1]._id;

  const evt2Res = await api('/api/events', {
    method: 'POST',
    token: tokenA,
    body: {
      organizationId: orgAId,
      name: 'Alpha AI Workshop',
      category: 'workshop',
      venue: 'Lab 2',
      startTime: new Date(now + 3600_000).toISOString(),
      endTime: new Date(now + 86400_000).toISOString(),
      registrationEnd: new Date(now + 43200_000).toISOString(),
      capacity: 1, // Capacity 1 to test atomic capacity control
      gates: ['Lab Door'],
    },
  });
  assert.equal(evt2Res.status, 201);
  const evt2Id = evt2Res.json.data.event._id;

  // 3. DATA ISOLATION: Organizer B cannot access or mutate Organizer A's event or org
  const crossOrgGet = await api(`/api/organizations/${orgAId}`, { token: tokenB });
  assert.equal(crossOrgGet.status, 403);

  const crossEventGet = await api(`/api/events/${evt1Id}`, { token: tokenB });
  assert.equal(crossEventGet.status, 403);

  const crossCreateEvt = await api('/api/events', {
    method: 'POST',
    token: tokenB,
    body: {
      organizationId: orgAId,
      name: 'Hijack Event',
      category: 'concert',
      venue: 'Hack',
      startTime: new Date(now + 3600_000).toISOString(),
      endTime: new Date(now + 7200_000).toISOString(),
      registrationEnd: new Date(now + 3600_000).toISOString(),
      capacity: 10,
    },
  });
  assert.equal(crossCreateEvt.status, 403);
  assert.notEqual(orgAId, orgBId);

  // 4. REGISTRATION VALIDATION & ATOMIC CAPACITY
  // Missing required custom field fails 400
  const missingCustomRes = await api(`/api/registrations/events/${evt1Id}`, {
    method: 'POST',
    body: {
      name: 'Riya Student',
      email: 'riya@campus.edu',
      password: 'Password123!',
    },
  });
  assert.equal(missingCustomRes.status, 400);

  // Valid registration for Event 1 issues signed QR ticket
  const reg1Res = await api(`/api/registrations/events/${evt1Id}`, {
    method: 'POST',
    body: {
      name: 'Riya Student',
      email: 'riya@campus.edu',
      externalId: 'CS2026-100',
      password: 'Password123!',
      customResponses: { tshirt: 'M' },
    },
  });
  assert.equal(reg1Res.status, 201);
  const qrToken1 = reg1Res.json.data.ticket.qrToken;
  const ticketCode1 = reg1Res.json.data.ticket.ticketId;
  assert.ok(qrToken1.includes('.'));

  // Duplicate email for same event returns 409
  const dupRegRes = await api(`/api/registrations/events/${evt1Id}`, {
    method: 'POST',
    body: {
      name: 'Riya Duplicate',
      email: 'riya@campus.edu',
      customResponses: { tshirt: 'L' },
    },
  });
  assert.equal(dupRegRes.status, 409);

  // Concurrent registrations on Event 2 (capacity: 1) never oversell
  const [capRes1, capRes2] = await Promise.all([
    api(`/api/registrations/events/${evt2Id}`, {
      method: 'POST',
      body: { name: 'User One', email: 'one@campus.edu' },
    }),
    api(`/api/registrations/events/${evt2Id}`, {
      method: 'POST',
      body: { name: 'User Two', email: 'two@campus.edu' },
    }),
  ]);
  const capStatuses = [capRes1.status, capRes2.status].sort();
  assert.deepEqual(capStatuses, [201, 409]);

  // 5. VOLUNTEER ASSIGNMENT & GATE/EVENT ISOLATION
  const assignRes = await api(`/api/events/${evt1Id}/volunteers`, {
    method: 'POST',
    token: tokenA,
    body: {
      name: 'Gate A Volunteer',
      email: 'vol.a@campus.edu',
      password: 'Password123!',
      assignedGates: [gateAId],
    },
  });
  assert.equal(assignRes.status, 201);

  const volLoginRes = await api('/api/auth/login', {
    method: 'POST',
    body: {
      email: 'vol.a@campus.edu',
      password: 'Password123!',
      portalRole: 'volunteer',
    },
  });
  assert.equal(volLoginRes.status, 200);
  const volToken = volLoginRes.json.data.accessToken;

  // Volunteer cannot sign in via admin portal
  const wrongPortalRes = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'vol.a@campus.edu', password: 'Password123!', portalRole: 'admin' },
  });
  assert.equal(wrongPortalRes.status, 403);

  // Volunteer cannot scan for Event 2 (unassigned event)
  const crossScanEvent = await api('/api/checkin/scan', {
    method: 'POST',
    token: volToken,
    body: { eventId: evt2Id, ticketId: ticketCode1 },
  });
  assert.equal(crossScanEvent.status, 403);

  // Volunteer cannot scan at Gate B (unassigned gate)
  const wrongGateScan = await api('/api/checkin/scan', {
    method: 'POST',
    token: volToken,
    body: { eventId: evt1Id, gateId: gateBId, qrToken: qrToken1 },
  });
  assert.equal(wrongGateScan.status, 403);

  // Tampered QR signature rejected
  const tamperedQr = `${qrToken1.slice(0, -4)}XXXX`;
  const tamperedScan = await api('/api/checkin/scan', {
    method: 'POST',
    token: volToken,
    body: { eventId: evt1Id, gateId: gateAId, qrToken: tamperedQr },
  });
  assert.equal(tamperedScan.status, 400);
  assert.equal(tamperedScan.json.data.result, 'rejected_invalid');

  // Event 1 Ticket scanned at Event 2 by Organizer A -> rejected_wrong_event
  const wrongEvtTicketScan = await api('/api/checkin/scan', {
    method: 'POST',
    token: tokenA,
    body: { eventId: evt2Id, qrToken: qrToken1 },
  });
  assert.equal(wrongEvtTicketScan.status, 403);
  assert.equal(wrongEvtTicketScan.json.data.result, 'rejected_wrong_event');

  // 6. ATOMIC CONCURRENT CHECK-IN: Two simultaneous scans on same valid QR -> 1 wins, 1 rejected_duplicate
  const [scan1, scan2] = await Promise.all([
    api('/api/checkin/scan', {
      method: 'POST',
      token: volToken,
      body: { eventId: evt1Id, gateId: gateAId, qrToken: qrToken1 },
    }),
    api('/api/checkin/scan', {
      method: 'POST',
      token: volToken,
      body: { eventId: evt1Id, gateId: gateAId, qrToken: qrToken1 },
    }),
  ]);
  const scanStatuses = [scan1.status, scan2.status].sort();
  assert.deepEqual(scanStatuses, [200, 409]);

  // 7. OFFLINE SYNC BATCH & CONFLICT DETECTION + IDEMPOTENCY
  const batchId = crypto.randomUUID();
  const clientScanId = crypto.randomUUID();
  const syncRes = await api('/api/checkin/sync', {
    method: 'POST',
    token: volToken,
    body: {
      eventId: evt1Id,
      deviceId: 'gate-a-tablet',
      batchId,
      records: [{ clientScanId, qrToken: qrToken1, gateId: gateAId, scannedAt: new Date().toISOString() }],
    },
  });
  assert.equal(syncRes.status, 200);
  assert.equal(syncRes.json.data.batch.processingStatus, 'completed_with_conflicts');
  assert.equal(syncRes.json.data.batch.summary.conflicts, 1);

  // Analytics & Password Reset
  const analyticsRes = await api(`/api/events/${evt1Id}/analytics`, { token: tokenA });
  assert.equal(analyticsRes.status, 200);
  assert.equal(analyticsRes.json.data.summary.totalRegistrations, 1);
  assert.equal(analyticsRes.json.data.summary.successfulCheckIns, 1);
  assert.equal(analyticsRes.json.data.summary.pendingOfflineConflicts, 1);

  // Invalid API ID request returns clean 400
  const invalidIdRes = await api('/api/events/not-a-valid-id', { token: tokenA });
  assert.equal(invalidIdRes.status, 400);

  // Password reset workflow
  const forgotRes = await api('/api/auth/forgot-password', {
    method: 'POST',
    body: { email: 'riya@campus.edu' },
  });
  assert.equal(forgotRes.status, 200);
  const resetToken = forgotRes.json.data.devResetToken;
  assert.ok(resetToken);

  const resetRes = await api('/api/auth/reset-password', {
    method: 'POST',
    body: { token: resetToken, newPassword: 'NewPassword456!' },
  });
  assert.equal(resetRes.status, 200);

  const reloginRes = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'riya@campus.edu', password: 'NewPassword456!' },
  });
  assert.equal(reloginRes.status, 200);
});
