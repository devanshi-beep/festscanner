import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { getQrKeyPair } from '../src/config/crypto.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { Gate } from '../src/models/Gate.js';
import { Registration } from '../src/models/Registration.js';
import { ScanLog } from '../src/models/ScanLog.js';
import { Ticket } from '../src/models/Ticket.js';
import { createSignedTicketCrypto, formatQrToken } from '../src/services/qrService.js';

const TEST_DB_URI = 'mongodb://127.0.0.1:27017/fest_checkin_scanner_repair_test';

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

test('Scanner Repair E2E: Redundant Name field tolerance, QR verification, wrong event/gate, cancelled/expired, concurrency & offline sync', async () => {
  const orgRes = await api('/api/auth/register-organizer', {
    method: 'POST',
    body: {
      name: 'Scanner Audit Lead',
      email: 'audit.scanner@example.com',
      password: 'Password123!',
      organizationName: 'Universal Audit Org',
    },
  });
  assert.equal(orgRes.status, 201);
  const orgToken = orgRes.json.data.accessToken;
  const orgId = orgRes.json.data.organization._id;

  const now = Date.now();
  // Create Event A with legacy redundant "Name" custom field + Phone + Adm no
  const evtARes = await api('/api/events', {
    method: 'POST',
    token: orgToken,
    body: {
      organizationId: orgId,
      name: 'Annual Campus Fest Test',
      category: 'College Fest',
      venue: 'Main Arena',
      startTime: new Date(now + 12 * 3600_000).toISOString(),
      endTime: new Date(now + 48 * 3600_000).toISOString(),
      registrationEnd: new Date(now + 24 * 3600_000).toISOString(),
      capacity: 100,
      customFields: [
        { key: 'field_1', label: 'Name', type: 'text', required: true },
        { key: 'field_2', label: 'Phone', type: 'phone', required: true },
        { key: 'field_3', label: 'Adm no', type: 'number', required: true },
      ],
      gates: ['Main Gate', 'Side Gate'],
      status: 'published',
    },
  });
  assert.equal(evtARes.status, 201);
  const eventA = evtARes.json.data.event;
  const gatesA = await Gate.find({ eventId: eventA._id }).sort({ name: 1 });
  const mainGate = gatesA.find((g) => g.name === 'Main Gate') || gatesA[0];
  const sideGate = gatesA.find((g) => g.name === 'Side Gate') || gatesA[1];

  // Event B for wrong-event QR testing
  const evtBRes = await api('/api/events', {
    method: 'POST',
    token: orgToken,
    body: {
      organizationId: orgId,
      name: 'Independent Music Night',
      category: 'Concert',
      venue: 'Stage 2',
      startTime: new Date(now + 12 * 3600_000).toISOString(),
      endTime: new Date(now + 48 * 3600_000).toISOString(),
      registrationEnd: new Date(now + 24 * 3600_000).toISOString(),
      capacity: 100,
      gates: ['Concert Entry'],
      status: 'published',
    },
  });
  assert.equal(evtBRes.status, 201);
  const eventB = evtBRes.json.data.event;

  // Register Attendee 1 WITHOUT sending redundant field_1 Name manually -> backend satisfies from Full Name!
  const reg1Res = await api(`/api/registrations/events/${eventA._id}`, {
    method: 'POST',
    body: {
      name: 'Neha Verma',
      email: 'neha.audit@example.com',
      password: 'Password123!',
      customResponses: { field_2: '9876543210', field_3: '2026045' },
    },
  });
  assert.equal(reg1Res.status, 201);
  assert.equal(reg1Res.json.data.registration.attendee.name, 'Neha Verma');
  assert.equal(reg1Res.json.data.registration.attendee.phone, '9876543210');

  const ticket1 = reg1Res.json.data.ticket;

  // Register Attendee 2 (concurrent test), Attendee 3 (cancelled test), Attendee 4 (offline test), Attendee 5 (Event B)
  const [reg2Res, reg3Res, reg4Res, regBRes] = await Promise.all([
    api(`/api/registrations/events/${eventA._id}`, {
      method: 'POST',
      body: {
        name: 'Concurrent Guest',
        email: 'conc.audit@example.com',
        password: 'Password123!',
        customResponses: { field_2: '9876500001', field_3: '2026046' },
      },
    }),
    api(`/api/registrations/events/${eventA._id}`, {
      method: 'POST',
      body: {
        name: 'Cancelled Guest',
        email: 'cancel.audit@example.com',
        password: 'Password123!',
        customResponses: { field_2: '9876500002', field_3: '2026047' },
      },
    }),
    api(`/api/registrations/events/${eventA._id}`, {
      method: 'POST',
      body: {
        name: 'Offline Guest',
        email: 'offline.audit@example.com',
        password: 'Password123!',
        customResponses: { field_2: '9876500003', field_3: '2026048' },
      },
    }),
    api(`/api/registrations/events/${eventB._id}`, {
      method: 'POST',
      body: {
        name: 'Event B Guest',
        email: 'evtb.audit@example.com',
        password: 'Password123!',
      },
    }),
  ]);
  const ticket2 = reg2Res.json.data.ticket;
  const ticket3 = reg3Res.json.data.ticket;
  const ticket4 = reg4Res.json.data.ticket;
  const ticketB = regBRes.json.data.ticket;

  // Mark registration 3 as cancelled
  await Registration.findByIdAndUpdate(reg3Res.json.data.registration._id, {
    $set: { status: 'cancelled' },
  });

  // Create 2 Volunteers: vol1 restricted to Main Gate ONLY; vol2 restricted to Side Gate ONLY
  await Promise.all([
    api(`/api/events/${eventA._id}/volunteers`, {
      method: 'POST',
      token: orgToken,
      body: {
        name: 'Vol Main',
        email: 'vol.main@example.com',
        password: 'Password123!',
        assignedGates: [mainGate._id],
      },
    }),
    api(`/api/events/${eventA._id}/volunteers`, {
      method: 'POST',
      token: orgToken,
      body: {
        name: 'Vol Side',
        email: 'vol.side@example.com',
        password: 'Password123!',
        assignedGates: [sideGate._id],
      },
    }),
  ]);

  const [v1Login, v2Login] = await Promise.all([
    api('/api/auth/login', {
      method: 'POST',
      body: { email: 'vol.main@example.com', password: 'Password123!', portalRole: 'volunteer' },
    }),
    api('/api/auth/login', {
      method: 'POST',
      body: { email: 'vol.side@example.com', password: 'Password123!', portalRole: 'volunteer' },
    }),
  ]);
  const v1Token = v1Login.json.data.accessToken;
  const v2Token = v2Login.json.data.accessToken;

  // TEST 2: Valid QR -> ENTRY APPROVED
  const tStart = performance.now();
  const validScan = await api('/api/checkin/scan', {
    method: 'POST',
    token: v1Token,
    body: { eventId: eventA._id, gateId: mainGate._id, qrToken: ticket1.qrToken },
  });
  const scanLatencyMs = performance.now() - tStart;
  assert.equal(validScan.status, 200);
  assert.equal(validScan.json.data.result, 'approved');
  assert.equal(validScan.json.data.attendee.name, 'Neha Verma');
  assert.equal(validScan.json.data.gateName, 'Main Gate');
  assert.ok(scanLatencyMs < 1000, `Online scan took ${scanLatencyMs}ms`);

  // TEST 3: Duplicate QR -> ALREADY CHECKED IN (rejected_duplicate with previousScan)
  const dupScan = await api('/api/checkin/scan', {
    method: 'POST',
    token: v1Token,
    body: { eventId: eventA._id, gateId: mainGate._id, qrToken: ticket1.qrToken },
  });
  assert.equal(dupScan.status, 409);
  assert.equal(dupScan.json.data.result, 'rejected_duplicate');
  assert.equal(dupScan.json.data.previousScan.gateName, 'Main Gate');

  // TEST 4: Invalid/Random QR -> INVALID TICKET
  const randomQr = await api('/api/checkin/scan', {
    method: 'POST',
    token: v1Token,
    body: { eventId: eventA._id, gateId: mainGate._id, qrToken: 'random_not_a_ticket_qr_payload' },
  });
  assert.equal(randomQr.status, 400);
  assert.equal(randomQr.json.data.result, 'rejected_invalid');

  // TEST 5: Modified QR payload -> verification fails
  const [rawPayload, rawSig] = ticket1.qrToken.split('.');
  const decoded = JSON.parse(Buffer.from(rawPayload, 'base64url').toString('utf8'));
  decoded.tid = 'TKT-FAKE-999';
  const modifiedPayload = Buffer.from(JSON.stringify(decoded), 'utf8').toString('base64url');
  const modifiedQr = await api('/api/checkin/scan', {
    method: 'POST',
    token: v1Token,
    body: { eventId: eventA._id, gateId: mainGate._id, qrToken: `${modifiedPayload}.${rawSig}` },
  });
  assert.equal(modifiedQr.status, 400);
  assert.equal(modifiedQr.json.data.result, 'rejected_invalid');

  // TEST 6: Wrong Event QR -> rejected_wrong_event
  const wrongEvt = await api('/api/checkin/scan', {
    method: 'POST',
    token: v1Token,
    body: { eventId: eventA._id, gateId: mainGate._id, qrToken: ticketB.qrToken },
  });
  assert.equal(wrongEvt.status, 403);
  assert.equal(wrongEvt.json.data.result, 'rejected_wrong_event');

  // TEST 7: Two simultaneous scanners on Ticket 2 -> strictly 1 approved, 1 rejected_duplicate
  const [sim1, sim2] = await Promise.all([
    api('/api/checkin/scan', {
      method: 'POST',
      token: v1Token,
      body: { eventId: eventA._id, gateId: mainGate._id, qrToken: ticket2.qrToken },
    }),
    api('/api/checkin/scan', {
      method: 'POST',
      token: v2Token,
      body: { eventId: eventA._id, gateId: sideGate._id, qrToken: ticket2.qrToken },
    }),
  ]);
  const simStatuses = [sim1.status, sim2.status].sort();
  assert.deepEqual(simStatuses, [200, 409]);

  // TEST 8: Wrong Gate -> rejected 403 VOLUNTEER_GATE_FORBIDDEN
  const wrongGate = await api('/api/checkin/scan', {
    method: 'POST',
    token: v1Token,
    body: { eventId: eventA._id, gateId: sideGate._id, qrToken: ticket4.qrToken },
  });
  assert.equal(wrongGate.status, 403);
  assert.equal(wrongGate.json.code, 'VOLUNTEER_GATE_FORBIDDEN');

  // Cancelled registration -> rejected_revoked
  const cancelledScan = await api('/api/checkin/scan', {
    method: 'POST',
    token: v1Token,
    body: { eventId: eventA._id, gateId: mainGate._id, qrToken: ticket3.qrToken },
  });
  assert.equal(cancelledScan.status, 403);
  assert.equal(cancelledScan.json.data.result, 'rejected_revoked');

  // Expired signed QR -> rejected_expired
  const expiredCrypto = createSignedTicketCrypto({
    ticketId: ticket4.ticketId,
    eventId: eventA._id,
    expiresAt: new Date(Date.now() - 3600_000),
  });
  const expiredQr = await api('/api/checkin/scan', {
    method: 'POST',
    token: v1Token,
    body: {
      eventId: eventA._id,
      gateId: mainGate._id,
      qrToken: formatQrToken(expiredCrypto),
    },
  });
  assert.equal(expiredQr.status, 410);
  assert.equal(expiredQr.json.data.result, 'rejected_expired');

  // TEST 9 & 12: Offline Sync preserves original timestamp, detects conflict, and records attendance cleanly
  const offlineTime = new Date(Date.now() - 120_000).toISOString();
  const offlineCid = crypto.randomUUID();
  const syncRes = await api('/api/checkin/sync', {
    method: 'POST',
    token: v1Token,
    body: {
      eventId: eventA._id,
      deviceId: 'scanner-audit-device-1',
      batchId: crypto.randomUUID(),
      records: [
        {
          clientScanId: offlineCid,
          qrToken: ticket4.qrToken,
          gateId: mainGate._id,
          scannedAt: offlineTime,
        },
        {
          clientScanId: crypto.randomUUID(),
          qrToken: ticket1.qrToken, // already admitted online -> conflict!
          gateId: mainGate._id,
          scannedAt: offlineTime,
        },
      ],
    },
  });
  assert.equal(syncRes.status, 200);
  assert.equal(syncRes.json.data.batch.summary.approved, 1);
  assert.equal(syncRes.json.data.batch.summary.conflicts, 1);

  const syncedTicket4 = await Ticket.findOne({ ticketId: ticket4.ticketId });
  assert.equal(syncedTicket4.status, 'checked_in');
  const syncedLog4 = await ScanLog.findOne({ clientScanId: offlineCid });
  assert.equal(new Date(syncedLog4.scannedAt).toISOString(), offlineTime);
});
