import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { getQrKeyPair } from '../src/config/crypto.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { Event } from '../src/models/Event.js';
import { ScanLog } from '../src/models/ScanLog.js';
import { Ticket } from '../src/models/Ticket.js';
import { VolunteerAssignment } from '../src/models/VolunteerAssignment.js';

const TEST_DB_URI = 'mongodb://127.0.0.1:27017/fest_checkin_phase5_test';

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

test('Phase 5: Concurrency (2, 10, 30, 50 simultaneous scans), security checks & paginated scan history', async () => {
  // 1. Setup Organizer & 2 independent Events (Concert + Workshop)
  const orgRes = await api('/api/auth/register-organizer', {
    method: 'POST',
    body: {
      name: 'Phase 5 Organizer',
      email: 'phase5org@fest.edu',
      password: 'Password123!',
      organizationName: 'Phase 5 Productions',
    },
  });
  assert.equal(orgRes.status, 201);
  const orgToken = orgRes.json.data.accessToken;
  const orgId = orgRes.json.data.organization._id;

  const now = Date.now();
  const futureStart = new Date(now + 12 * 3600_000).toISOString();
  const futureEnd = new Date(now + 48 * 3600_000).toISOString();
  const regOpenEnd = new Date(now + 24 * 3600_000).toISOString();

  const eventARes = await api('/api/events', {
    method: 'POST',
    token: orgToken,
    body: {
      organizationId: orgId,
      name: 'Midnight Bass Concert',
      category: 'concert',
      venue: 'Main Arena',
      startTime: futureStart,
      endTime: futureEnd,
      registrationEnd: regOpenEnd,
      capacity: 500,
    },
  });
  assert.equal(eventARes.status, 201);
  const eventA = eventARes.json.data.event;

  const eventBRes = await api('/api/events', {
    method: 'POST',
    token: orgToken,
    body: {
      organizationId: orgId,
      name: 'Design Systems Workshop',
      category: 'workshop',
      venue: 'Studio 4',
      startTime: futureStart,
      endTime: futureEnd,
      registrationEnd: regOpenEnd,
      capacity: 100,
    },
  });
  assert.equal(eventBRes.status, 201);
  const eventB = eventBRes.json.data.event;

  // 2. Create Gates on Event A and Event B
  const gateA1Res = await api(`/api/events/${eventA._id}/gates`, {
    method: 'POST',
    token: orgToken,
    body: { name: 'North VIP Gate', location: 'North Wing' },
  });
  const gateA2Res = await api(`/api/events/${eventA._id}/gates`, {
    method: 'POST',
    token: orgToken,
    body: { name: 'South Main Gate', location: 'South Wing' },
  });
  const gateB1Res = await api(`/api/events/${eventB._id}/gates`, {
    method: 'POST',
    token: orgToken,
    body: { name: 'Workshop Lobby', location: 'Floor 2' },
  });
  assert.equal(gateA1Res.status, 201);
  assert.equal(gateA2Res.status, 201);
  assert.equal(gateB1Res.status, 201);
  const gateA1 = gateA1Res.json.data.gate;
  const gateA2 = gateA2Res.json.data.gate;
  const gateB1 = gateB1Res.json.data.gate;

  // 3. Create 3 Volunteers: vol1 (Event A: A1 & A2), vol2 (Event A: A1 & A2), volB (Event B only, restricted to gateB1)
  const vol1Res = await api(`/api/events/${eventA._id}/volunteers`, {
    method: 'POST',
    token: orgToken,
    body: {
      name: 'Scanner One',
      email: 'vol1@fest.edu',
      password: 'Volunteer123!',
      assignedGates: [gateA1._id, gateA2._id],
    },
  });
  const vol2Res = await api(`/api/events/${eventA._id}/volunteers`, {
    method: 'POST',
    token: orgToken,
    body: {
      name: 'Scanner Two',
      email: 'vol2@fest.edu',
      password: 'Volunteer123!',
      assignedGates: [gateA1._id, gateA2._id],
    },
  });
  const volBRes = await api(`/api/events/${eventB._id}/volunteers`, {
    method: 'POST',
    token: orgToken,
    body: {
      name: 'Workshop Scanner',
      email: 'volb@fest.edu',
      password: 'Volunteer123!',
      assignedGates: [gateB1._id],
    },
  });
  assert.equal(vol1Res.status, 201);
  assert.equal(vol2Res.status, 201);
  assert.equal(volBRes.status, 201);

  // Login all 3 volunteers
  const [login1, login2, loginB] = await Promise.all([
    api('/api/auth/login', {
      method: 'POST',
      body: { email: 'vol1@fest.edu', password: 'Volunteer123!', portalRole: 'volunteer' },
    }),
    api('/api/auth/login', {
      method: 'POST',
      body: { email: 'vol2@fest.edu', password: 'Volunteer123!', portalRole: 'volunteer' },
    }),
    api('/api/auth/login', {
      method: 'POST',
      body: { email: 'volb@fest.edu', password: 'Volunteer123!', portalRole: 'volunteer' },
    }),
  ]);
  const vol1Token = login1.json.data.accessToken;
  const vol2Token = login2.json.data.accessToken;
  const volBToken = loginB.json.data.accessToken;

  // 4. Register 7 attendees for Event A (4 concurrency tiers + revoked + expired + idempotent) and 1 for Event B
  const eventATickets = [];
  for (let i = 0; i < 7; i += 1) {
    const reg = await api(`/api/registrations/events/${eventA._id}`, {
      method: 'POST',
      body: {
        name: `Attendee ${i + 1}`,
        email: `att${i + 1}@example.com`,
        phone: `+1555000100${i}`,
        password: 'Password123!',
      },
    });
    assert.equal(reg.status, 201);
    eventATickets.push(reg.json.data.ticket);
  }

  const eventBReg = await api(`/api/registrations/events/${eventB._id}`, {
    method: 'POST',
    body: {
      name: 'Workshop Attendee',
      email: 'wshop@example.com',
      password: 'Password123!',
    },
  });
  assert.equal(eventBReg.status, 201);
  const ticketB = eventBReg.json.data.ticket;

  // 5. Run simultaneous scan concurrency bursts: 2, 10, 30, 50
  const burstSizes = [2, 10, 30, 50];
  let expectedApprovedTotal = 0;

  for (let idx = 0; idx < burstSizes.length; idx += 1) {
    const concurrency = burstSizes[idx];
    const targetTicket = eventATickets[idx];

    const requests = Array.from({ length: concurrency }, (_, k) =>
      api('/api/checkin/scan', {
        method: 'POST',
        token: k % 2 === 0 ? vol1Token : vol2Token,
        body: {
          eventId: eventA._id,
          gateId: k % 2 === 0 ? gateA1._id : gateA2._id,
          qrToken: targetTicket.qrToken,
          deviceId: `device-${k}`,
        },
      })
    );

    const outcomes = await Promise.all(requests);
    const approved = outcomes.filter((r) => r.status === 200 && r.json.data?.approved === true);
    const duplicates = outcomes.filter(
      (r) => r.status === 409 && r.json.data?.result === 'rejected_duplicate'
    );

    assert.equal(
      approved.length,
      1,
      `Expected exactly 1 approval for ${concurrency} simultaneous scans, got ${approved.length}`
    );
    assert.equal(
      duplicates.length,
      concurrency - 1,
      `Expected ${concurrency - 1} duplicate rejections for ${concurrency} simultaneous scans, got ${duplicates.length}`
    );

    // Every duplicate response should carry previousScan metadata
    for (const dup of duplicates) {
      assert.ok(dup.json.data.previousScan?.checkedInAt, 'Expected previousScan.checkedInAt');
    }

    // Verify DB state strictly
    const dbTicket = await Ticket.findOne({ ticketId: targetTicket.ticketId }).lean();
    assert.equal(dbTicket.status, 'checked_in');

    const dbLogs = await ScanLog.find({ ticketId: targetTicket.ticketId }).lean();
    assert.equal(dbLogs.length, concurrency);
    assert.equal(dbLogs.filter((l) => l.verificationResult === 'approved').length, 1);
    assert.equal(
      dbLogs.filter((l) => l.verificationResult === 'rejected_duplicate').length,
      concurrency - 1
    );

    expectedApprovedTotal += 1;
    const dbEvent = await Event.findById(eventA._id).lean();
    assert.equal(dbEvent.checkedInCount, expectedApprovedTotal);
  }

  // 6. Test clientScanId idempotent retry on ticket #5
  const idempotentTicket = eventATickets[4];
  const fixedClientScanId = crypto.randomUUID();
  const firstIdem = await api('/api/checkin/scan', {
    method: 'POST',
    token: vol1Token,
    body: {
      eventId: eventA._id,
      gateId: gateA1._id,
      qrToken: idempotentTicket.qrToken,
      clientScanId: fixedClientScanId,
    },
  });
  assert.equal(firstIdem.status, 200);
  assert.equal(firstIdem.json.data.approved, true);
  assert.equal(firstIdem.json.data.duplicateRetry, false);

  const retryIdem = await api('/api/checkin/scan', {
    method: 'POST',
    token: vol1Token,
    body: {
      eventId: eventA._id,
      gateId: gateA1._id,
      qrToken: idempotentTicket.qrToken,
      clientScanId: fixedClientScanId,
    },
  });
  assert.equal(retryIdem.status, 200);
  assert.equal(retryIdem.json.data.approved, true);
  assert.equal(retryIdem.json.data.duplicateRetry, true);

  // Event counter must only increment once
  expectedApprovedTotal += 1;
  assert.equal((await Event.findById(eventA._id).lean()).checkedInCount, expectedApprovedTotal);

  // 7. Cross-event QR rejection (ticketB scanned at eventA)
  const crossEventRes = await api('/api/checkin/scan', {
    method: 'POST',
    token: vol1Token,
    body: {
      eventId: eventA._id,
      gateId: gateA1._id,
      qrToken: ticketB.qrToken,
    },
  });
  assert.equal(crossEventRes.status, 403);
  assert.equal(crossEventRes.json.data.result, 'rejected_wrong_event');

  // 8. Forged / tampered QR rejection
  const parts = eventATickets[5].qrToken.split('.');
  parts[1] = Buffer.from(JSON.stringify({ v: 1, tid: 'FAKE', eid: eventA._id })).toString('base64url');
  const forgedRes = await api('/api/checkin/scan', {
    method: 'POST',
    token: vol1Token,
    body: {
      eventId: eventA._id,
      gateId: gateA1._id,
      qrToken: parts.join('.'),
    },
  });
  assert.equal(forgedRes.status, 400);
  assert.equal(forgedRes.json.data.result, 'rejected_invalid');

  // 9. Revoked ticket rejection & Expired ticket rejection
  await Ticket.updateOne({ ticketId: eventATickets[5].ticketId }, { $set: { status: 'revoked' } });
  const revokedRes = await api('/api/checkin/scan', {
    method: 'POST',
    token: vol1Token,
    body: { eventId: eventA._id, gateId: gateA1._id, qrToken: eventATickets[5].qrToken },
  });
  assert.equal(revokedRes.status, 403);
  assert.equal(revokedRes.json.data.result, 'rejected_revoked');

  await Ticket.updateOne(
    { ticketId: eventATickets[6].ticketId },
    { $set: { expiresAt: new Date(Date.now() - 60_000) } }
  );
  const expiredRes = await api('/api/checkin/scan', {
    method: 'POST',
    token: vol1Token,
    body: { eventId: eventA._id, gateId: gateA1._id, qrToken: eventATickets[6].qrToken },
  });
  assert.equal(expiredRes.status, 410);
  assert.equal(expiredRes.json.data.result, 'rejected_expired');

  // 10. Authorization enforcement: wrong event & unassigned gate & manual lookup disabled
  const wrongEventVol = await api('/api/checkin/scan', {
    method: 'POST',
    token: volBToken,
    body: { eventId: eventA._id, gateId: gateA1._id, qrToken: eventATickets[0].qrToken },
  });
  assert.equal(wrongEventVol.status, 403);
  assert.equal(wrongEventVol.json.code, 'VOLUNTEER_EVENT_FORBIDDEN');

  // Restrict vol1 to gateA1 only and disable manual lookup
  await VolunteerAssignment.updateOne(
    { volunteerId: vol1Res.json.data.assignment.volunteerId._id, eventId: eventA._id },
    { $set: { assignedGates: [gateA1._id], 'permissions.canManualLookup': false } }
  );

  const wrongGateRes = await api('/api/checkin/scan', {
    method: 'POST',
    token: vol1Token,
    body: { eventId: eventA._id, gateId: gateA2._id, qrToken: eventATickets[0].qrToken },
  });
  assert.equal(wrongGateRes.status, 403);
  assert.equal(wrongGateRes.json.code, 'VOLUNTEER_GATE_FORBIDDEN');

  const disabledManualRes = await api('/api/checkin/scan', {
    method: 'POST',
    token: vol1Token,
    body: { eventId: eventA._id, gateId: gateA1._id, ticketId: eventATickets[0].ticketId },
  });
  assert.equal(disabledManualRes.status, 403);
  assert.equal(disabledManualRes.json.code, 'VOLUNTEER_MANUAL_LOOKUP_FORBIDDEN');

  // 11. Paginated scan history check
  const page1 = await api(`/api/checkin/history?eventId=${eventA._id}&page=1&limit=10`, {
    token: vol1Token,
  });
  assert.equal(page1.status, 200);
  assert.equal(page1.json.data.scans.length, 10);
  assert.ok(page1.json.data.pagination.total >= 45);
  assert.ok(page1.json.data.pagination.totalPages >= 5);
});
