import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import mongoose from 'mongoose';
import { io as ioClient } from 'socket.io-client';
import { createApp } from '../src/app.js';
import { getQrKeyPair } from '../src/config/crypto.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { initSocketServer } from '../src/services/socketService.js';

const TEST_DB_URI = 'mongodb://127.0.0.1:27017/fest_checkin_phase7_test';

let server;
let ioServer;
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

test.before(async () => {
  getQrKeyPair();
  await connectDB(TEST_DB_URI);
  await mongoose.connection.dropDatabase();

  const app = createApp();
  server = http.createServer(app);
  ioServer = initSocketServer(server);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  if (ioServer) ioServer.close();
  if (server) {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
  await mongoose.connection.dropDatabase();
  await disconnectDB();
});

test('Phase 7: Multi-event overview, editing, explicit checkout occupancy, live presence, filtered reports & isolation', async () => {
  // 1. Register Org A and Org B
  const [orgARes, orgBRes] = await Promise.all([
    api('/api/auth/register-organizer', {
      method: 'POST',
      body: {
        name: 'Org A Lead',
        email: 'orga7@fest.edu',
        password: 'Password123!',
        organizationName: 'Org Alpha Events',
      },
    }),
    api('/api/auth/register-organizer', {
      method: 'POST',
      body: {
        name: 'Org B Lead',
        email: 'orgb7@fest.edu',
        password: 'Password123!',
        organizationName: 'Org Beta Events',
      },
    }),
  ]);
  assert.equal(orgARes.status, 201);
  assert.equal(orgBRes.status, 201);
  const orgAToken = orgARes.json.data.accessToken;
  const orgBToken = orgBRes.json.data.accessToken;
  const orgAId = orgARes.json.data.organization._id;

  const now = Date.now();
  // Create 2 independent events for Org A
  const [ev1Res, ev2Res] = await Promise.all([
    api('/api/events', {
      method: 'POST',
      token: orgAToken,
      body: {
        organizationId: orgAId,
        name: 'Arena Electronic Night',
        category: 'concert',
        venue: 'Main Stadium',
        startTime: new Date(now - 3600_000).toISOString(),
        endTime: new Date(now + 24 * 3600_000).toISOString(),
        registrationEnd: new Date(now + 12 * 3600_000).toISOString(),
        capacity: 300,
        gates: ['VIP Entry', 'General Entry'],
      },
    }),
    api('/api/events', {
      method: 'POST',
      token: orgAToken,
      body: {
        organizationId: orgAId,
        name: 'Founders Private Salon',
        category: 'private_party',
        venue: 'Sky Lounge',
        startTime: new Date(now + 48 * 3600_000).toISOString(),
        endTime: new Date(now + 60 * 3600_000).toISOString(),
        registrationEnd: new Date(now + 36 * 3600_000).toISOString(),
        capacity: 50,
        gates: ['Backstage Entry'],
      },
    }),
  ]);
  assert.equal(ev1Res.status, 201);
  assert.equal(ev2Res.status, 201);
  const event1 = ev1Res.json.data.event;
  const vipGate = ev1Res.json.data.gates.find((g) => g.name === 'VIP Entry');
  const genGate = ev1Res.json.data.gates.find((g) => g.name === 'General Entry');
  const event2 = ev2Res.json.data.event;

  // Edit Event 2 name, capacity, status lifecycle & verify Org B cannot edit Org A event
  const editForbidden = await api(`/api/events/${event1._id}`, {
    method: 'PATCH',
    token: orgBToken,
    body: { name: 'Hacked Event Name' },
  });
  assert.equal(editForbidden.status, 403);

  const editEv2 = await api(`/api/events/${event2._id}`, {
    method: 'PATCH',
    token: orgAToken,
    body: { name: 'Founders Summit Updated', capacity: 75, offlinePolicy: 'strict' },
  });
  assert.equal(editEv2.status, 200);
  assert.equal(editEv2.json.data.event.name, 'Founders Summit Updated');
  assert.equal(editEv2.json.data.event.capacity, 75);
  assert.equal(editEv2.json.data.event.offlinePolicy, 'strict');

  // Register 2 attendees on Event 1 and 1 on Event 2
  const [r1, r2, r3] = await Promise.all([
    api(`/api/registrations/events/${event1._id}`, {
      method: 'POST',
      body: { name: 'Concert Fan 1', email: 'fan1@example.com', password: 'Password123!' },
    }),
    api(`/api/registrations/events/${event1._id}`, {
      method: 'POST',
      body: { name: 'Concert Fan 2', email: 'fan2@example.com', password: 'Password123!' },
    }),
    api(`/api/registrations/events/${event2._id}`, {
      method: 'POST',
      body: { name: 'VIP Founder', email: 'founder@example.com', password: 'Password123!' },
    }),
  ]);
  assert.equal(r1.status, 201);
  assert.equal(r2.status, 201);
  assert.equal(r3.status, 201);
  const t1 = r1.json.data.ticket;
  const t2 = r2.json.data.ticket;

  // Assign volunteer to Event 1
  const volAssignRes = await api(`/api/events/${event1._id}/volunteers`, {
    method: 'POST',
    token: orgAToken,
    body: {
      name: 'Gate Staff A',
      email: 'staff7@fest.edu',
      password: 'Volunteer123!',
      assignedGates: [vipGate._id, genGate._id],
    },
  });
  assert.equal(volAssignRes.status, 201);
  const assignmentId = volAssignRes.json.data.assignment._id;

  const volLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'staff7@fest.edu', password: 'Volunteer123!', portalRole: 'volunteer' },
  });
  const volToken = volLogin.json.data.accessToken;

  // Socket.IO live presence + activity verification
  const orgSocket = ioClient(baseUrl, { auth: { token: orgAToken }, transports: ['websocket'] });
  const volSocket = ioClient(baseUrl, { auth: { token: volToken }, transports: ['websocket'] });
  try {
    await Promise.all([
      new Promise((resolve) => orgSocket.on('connect', resolve)),
      new Promise((resolve) => volSocket.on('connect', resolve)),
    ]);
  await new Promise((resolve) => orgSocket.emit('join:event', event1._id, resolve));
  const presenceEvents = [];
  orgSocket.on('volunteer:activity', (p) => presenceEvents.push(p));

  await new Promise((resolve) =>
    volSocket.emit('join:event', { eventId: event1._id, gateId: vipGate._id, deviceId: 'dev-vip-1' }, resolve)
  );

  // Admit t1 (VIP), t2 (General), plus 1 duplicate scan on t1
  assert.equal(
    (
      await api('/api/checkin/scan', {
        method: 'POST',
        token: volToken,
        body: { eventId: event1._id, gateId: vipGate._id, qrToken: t1.qrToken },
      })
    ).status,
    200
  );
  assert.equal(
    (
      await api('/api/checkin/scan', {
        method: 'POST',
        token: volToken,
        body: { eventId: event1._id, gateId: genGate._id, qrToken: t2.qrToken },
      })
    ).status,
    200
  );
  assert.equal(
    (
      await api('/api/checkin/scan', {
        method: 'POST',
        token: volToken,
        body: { eventId: event1._id, gateId: genGate._id, qrToken: t1.qrToken },
      })
    ).status,
    409
  );

  // Analytics before checkout: 3 entry scans, 2 unique admitted, 2 currentOccupancy
  const aBefore = await api(`/api/events/${event1._id}/analytics`, { token: orgAToken });
  assert.equal(aBefore.status, 200);
  assert.equal(aBefore.json.data.summary.totalRegistrations, 2);
  assert.equal(aBefore.json.data.summary.totalEntryScans, 3);
  assert.equal(aBefore.json.data.summary.uniqueAdmittedTickets, 2);
  assert.equal(aBefore.json.data.summary.currentOccupancy, 2);
  assert.equal(aBefore.json.data.summary.checkedOutCount, 0);
  assert.equal(aBefore.json.data.summary.duplicateAttempts, 1);

  // Explicit check-out for t1 updates currentOccupancy to 1 while uniqueAdmitted remains 2
  const checkoutRes = await api('/api/checkin/checkout', {
    method: 'POST',
    token: volToken,
    body: { eventId: event1._id, gateId: vipGate._id, ticketId: t1.ticketId },
  });
  assert.equal(checkoutRes.status, 200);
  assert.equal(checkoutRes.json.data.checkedOut, true);

  // Checked-out one-time ticket MUST NOT be admitted on re-scan!
  const reScan = await api('/api/checkin/scan', {
    method: 'POST',
    token: volToken,
    body: { eventId: event1._id, gateId: vipGate._id, qrToken: t1.qrToken },
  });
  assert.equal(reScan.status, 409);
  assert.equal(reScan.json.data.result, 'rejected_duplicate');

  const aAfter = await api(`/api/events/${event1._id}/analytics`, { token: orgAToken });
  assert.equal(aAfter.json.data.summary.uniqueAdmittedTickets, 2);
  assert.equal(aAfter.json.data.summary.checkedOutCount, 1);
  assert.equal(aAfter.json.data.summary.currentOccupancy, 1);

  // Verify Event 2 stays isolated
  const aEvent2 = await api(`/api/events/${event2._id}/analytics`, { token: orgAToken });
  assert.equal(aEvent2.json.data.summary.totalRegistrations, 1);
  assert.equal(aEvent2.json.data.summary.uniqueAdmittedTickets, 0);
  assert.equal(aEvent2.json.data.summary.currentOccupancy, 0);

  // Verify Organizer Portfolio Overview
  const overviewRes = await api('/api/events/overview', { token: orgAToken });
  assert.equal(overviewRes.status, 200);
  assert.equal(overviewRes.json.data.overview.totalEvents, 2);
  assert.equal(overviewRes.json.data.overview.activeEvents, 1);
  assert.equal(overviewRes.json.data.overview.upcomingEvents, 1);
  assert.equal(overviewRes.json.data.overview.totalRegistrations, 3);
  assert.equal(overviewRes.json.data.overview.confirmedCheckIns, 2);

  // Org B Overview must be 0
  const overviewB = await api('/api/events/overview', { token: orgBToken });
  assert.equal(overviewB.json.data.overview.totalEvents, 0);

  // Enriched Gates + Volunteers + Scan History endpoints
  const [gatesListRes, volsListRes, volScansRes] = await Promise.all([
    api(`/api/events/${event1._id}/gates`, { token: orgAToken }),
    api(`/api/events/${event1._id}/volunteers`, { token: orgAToken }),
    api(`/api/events/${event1._id}/volunteers/${assignmentId}/scans`, { token: orgAToken }),
  ]);
  assert.equal(gatesListRes.status, 200);
  const vipStats = gatesListRes.json.data.gates.find((g) => g.name === 'VIP Entry');
  assert.equal(vipStats.connectedDevicesCount, 1);
  assert.equal(vipStats.approvedEntries, 1);
  assert.equal(vipStats.rejectedScans, 1);

  assert.equal(volsListRes.status, 200);
  assert.equal(volsListRes.json.data.volunteers[0].isOnline, true);
  assert.equal(volsListRes.json.data.volunteers[0].lastDeviceId, 'dev-vip-1');
  assert.equal(volScansRes.status, 200);
  assert.ok(volScansRes.json.data.scans.length >= 4);

  // All 7 Report Exports + Query Filters + Org Isolation
  const reportTypes = [
    'registrations',
    'confirmed_attendees',
    'attendance',
    'rejected_scans',
    'duplicate_attempts',
    'conflicts',
    'volunteer_activity',
  ];
  for (const rType of reportTypes) {
    const expRes = await api(`/api/events/${event1._id}/reports/export?type=${rType}`, {
      token: orgAToken,
    });
    assert.equal(expRes.status, 200, `Expected 200 for report type ${rType}`);
    assert.ok(expRes.contentType.includes('text/csv'));
  }

  const filteredCheckedOut = await api(
    `/api/events/${event1._id}/reports/export?type=registrations&attendanceStatus=checked_out`,
    { token: orgAToken }
  );
  assert.equal(filteredCheckedOut.status, 200);
  assert.ok(filteredCheckedOut.text.includes('Concert Fan 1'));
  assert.ok(!filteredCheckedOut.text.includes('Concert Fan 2'));

  // Org B blocked from Event 1 exports
  const expForbidden = await api(`/api/events/${event1._id}/reports/export?type=registrations`, {
    token: orgBToken,
  });
  assert.equal(expForbidden.status, 403);

  // Archive lifecycle
  const archiveRes = await api(`/api/events/${event2._id}`, {
    method: 'PATCH',
    token: orgAToken,
    body: { status: 'archived' },
  });
  assert.equal(archiveRes.status, 200);
  assert.equal(archiveRes.json.data.event.status, 'archived');

  assert.ok(presenceEvents.length >= 1, 'Expected live volunteer:activity socket updates');
  } finally {
    volSocket.close();
    orgSocket.close();
  }
});
