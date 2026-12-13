import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import mongoose from 'mongoose';
import { io as ioClient } from 'socket.io-client';
import { createApp } from '../src/app.js';
import { getQrKeyPair } from '../src/config/crypto.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { initSocketServer } from '../src/services/socketService.js';
import { ScanLog } from '../src/models/ScanLog.js';
import { Ticket } from '../src/models/Ticket.js';

const TEST_DB_URI = 'mongodb://127.0.0.1:27017/fest_checkin_phase6_test';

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

test('Phase 6 (Tests A–E): Offline bundle PII minimization, policy, 2-device conflicts, unauthorized gate, idempotency & syncStats', async () => {
  // 1. Setup 2 organizers + 1 event (provisional -> strict policy update) + 2 gates + 2 volunteers
  const [orgARes, orgBRes] = await Promise.all([
    api('/api/auth/register-organizer', {
      method: 'POST',
      body: {
        name: 'Phase 6 Organizer',
        email: 'phase6org@fest.edu',
        password: 'Password123!',
        organizationName: 'Phase 6 Org',
      },
    }),
    api('/api/auth/register-organizer', {
      method: 'POST',
      body: {
        name: 'Other Org',
        email: 'other6org@fest.edu',
        password: 'Password123!',
        organizationName: 'Other Org Ltd',
      },
    }),
  ]);
  assert.equal(orgARes.status, 201);
  assert.equal(orgBRes.status, 201);
  const orgAToken = orgARes.json.data.accessToken;
  const orgBToken = orgBRes.json.data.accessToken;
  const orgAId = orgARes.json.data.organization._id;

  const now = Date.now();
  const evRes = await api('/api/events', {
    method: 'POST',
    token: orgAToken,
    body: {
      organizationId: orgAId,
      name: 'Live Offline Test Concert',
      category: 'concert',
      venue: 'Grand Hall',
      startTime: new Date(now + 3600_000).toISOString(),
      endTime: new Date(now + 48 * 3600_000).toISOString(),
      registrationEnd: new Date(now + 24 * 3600_000).toISOString(),
      capacity: 100,
      offlinePolicy: 'provisional',
    },
  });
  assert.equal(evRes.status, 201);
  const event = evRes.json.data.event;
  assert.equal(event.offlinePolicy, 'provisional');

  const [g1Res, g2Res] = await Promise.all([
    api(`/api/events/${event._id}/gates`, {
      method: 'POST',
      token: orgAToken,
      body: { name: 'Gate Alpha', location: 'East' },
    }),
    api(`/api/events/${event._id}/gates`, {
      method: 'POST',
      token: orgAToken,
      body: { name: 'Gate Beta', location: 'West' },
    }),
  ]);
  const gateAlpha = g1Res.json.data.gate;
  const gateBeta = g2Res.json.data.gate;

  await Promise.all([
    api(`/api/events/${event._id}/volunteers`, {
      method: 'POST',
      token: orgAToken,
      body: {
        name: 'Alpha Volunteer',
        email: 'vol_alpha@fest.edu',
        password: 'Volunteer123!',
        assignedGates: [gateAlpha._id],
      },
    }),
    api(`/api/events/${event._id}/volunteers`, {
      method: 'POST',
      token: orgAToken,
      body: {
        name: 'Beta Volunteer',
        email: 'vol_beta@fest.edu',
        password: 'Volunteer123!',
        assignedGates: [gateBeta._id],
      },
    }),
  ]);

  const [volAlphaLogin, volBetaLogin] = await Promise.all([
    api('/api/auth/login', {
      method: 'POST',
      body: { email: 'vol_alpha@fest.edu', password: 'Volunteer123!', portalRole: 'volunteer' },
    }),
    api('/api/auth/login', {
      method: 'POST',
      body: { email: 'vol_beta@fest.edu', password: 'Volunteer123!', portalRole: 'volunteer' },
    }),
  ]);
  const volAlphaToken = volAlphaLogin.json.data.accessToken;
  const volBetaToken = volBetaLogin.json.data.accessToken;

  // 2. Socket.IO auth & room isolation check
  await assert.rejects(
    () =>
      new Promise((resolve, reject) => {
        const unauthSocket = ioClient(baseUrl, { transports: ['websocket'] });
        unauthSocket.on('connect', () => {
          unauthSocket.close();
          resolve();
        });
        unauthSocket.on('connect_error', (err) => {
          unauthSocket.close();
          reject(err);
        });
      })
  );

  const orgBSocket = ioClient(baseUrl, { auth: { token: orgBToken }, transports: ['websocket'] });
  await new Promise((resolve) => orgBSocket.on('connect', resolve));
  const deniedJoin = await new Promise((resolve) =>
    orgBSocket.emit('join:event', event._id, (ack) => resolve(ack))
  );
  assert.equal(deniedJoin.ok, false);
  orgBSocket.close();

  const orgASocket = ioClient(baseUrl, { auth: { token: orgAToken }, transports: ['websocket'] });
  await new Promise((resolve) => orgASocket.on('connect', resolve));
  const joined = await new Promise((resolve) =>
    orgASocket.emit('join:event', event._id, (ack) => resolve(ack))
  );
  assert.equal(joined.ok, true);

  const receivedEvents = [];
  for (const evName of [
    'registration:created',
    'scan:logged',
    'conflict:detected',
    'sync:completed',
    'conflict:resolved',
  ]) {
    orgASocket.on(evName, (payload) => receivedEvents.push({ evName, payload }));
  }

  // 3. Register 4 attendees
  const tickets = [];
  for (let i = 0; i < 4; i += 1) {
    const reg = await api(`/api/registrations/events/${event._id}`, {
      method: 'POST',
      body: {
        name: `Live Guest ${i + 1}`,
        email: `guest${i + 1}@example.com`,
        password: 'Password123!',
      },
    });
    assert.equal(reg.status, 201);
    tickets.push(reg.json.data.ticket);
  }

  await Ticket.updateOne(
    { ticketId: tickets[2].ticketId },
    { $set: { expiresAt: new Date(Date.now() - 60_000) } }
  );

  // 4. Verify Offline Preparation bundle downloads ONLY minimal non-PII data + volunteerAuth + offlinePolicy
  const bundleRes = await api(`/api/checkin/offline-bundle/${event._id}`, {
    token: volBetaToken,
  });
  assert.equal(bundleRes.status, 200);
  const bundle = bundleRes.json.data;
  assert.ok(bundle.publicKeyRawBase64);
  assert.equal(bundle.event.offlinePolicy, 'provisional');
  assert.ok(bundle.volunteerAuthorization.expiresAt);
  assert.equal(bundle.tickets.length, 4);
  assert.equal(bundle.tickets[0].attendeeName, undefined, 'No attendee PII should be stored in offline bundle');
  assert.equal(bundle.tickets[0].externalId, undefined, 'No externalId PII should be stored in offline bundle');

  // 5. Test C (Scenario 1 — online vs offline): Alpha admits ticket[0] online at Gate Alpha
  const onlineAdmit = await api('/api/checkin/scan', {
    method: 'POST',
    token: volAlphaToken,
    body: {
      eventId: event._id,
      gateId: gateAlpha._id,
      qrToken: tickets[0].qrToken,
    },
  });
  assert.equal(onlineAdmit.status, 200);

  // 6. Test C (Scenario 2 — TWO DISCONNECTED DEVICES):
  // Alpha (Device 1, offline) admits ticket[3] first and syncs
  const alphaBatch = await api('/api/checkin/sync', {
    method: 'POST',
    token: volAlphaToken,
    body: {
      eventId: event._id,
      deviceId: 'alpha-offline-phone',
      batchId: crypto.randomUUID(),
      records: [
        {
          clientScanId: crypto.randomUUID(),
          qrToken: tickets[3].qrToken,
          gateId: gateAlpha._id,
          scannedAt: new Date(Date.now() - 5000).toISOString(),
        },
      ],
    },
  });
  assert.equal(alphaBatch.status, 200);
  assert.equal(alphaBatch.json.data.batch.summary.approved, 1);

  // Beta (Device 2, disconnected) syncs:
  //   - ticket[0] -> already_admitted_online conflict
  //   - ticket[3] -> duplicate_offline_admission conflict
  //   - ticket[1] -> valid offline admission
  //   - ticket[2] -> expired offline rejection
  //   - forged QR -> invalid offline rejection
  //   - ticket[1] scanned at Gate Alpha (unauthorized for Beta!) -> unauthorized_gate conflict
  const batchId = crypto.randomUUID();
  const betaClientScanIds = Array.from({ length: 6 }, () => crypto.randomUUID());
  const syncPayload = {
    eventId: event._id,
    deviceId: 'beta-offline-tablet',
    batchId,
    records: [
      {
        clientScanId: betaClientScanIds[0],
        qrToken: tickets[0].qrToken,
        gateId: gateBeta._id,
        scannedAt: new Date().toISOString(),
      },
      {
        clientScanId: betaClientScanIds[1],
        qrToken: tickets[3].qrToken,
        gateId: gateBeta._id,
        scannedAt: new Date().toISOString(),
      },
      {
        clientScanId: betaClientScanIds[2],
        qrToken: tickets[1].qrToken,
        gateId: gateBeta._id,
        scannedAt: new Date().toISOString(),
      },
      {
        clientScanId: betaClientScanIds[3],
        ticketId: tickets[2].ticketId,
        gateId: gateBeta._id,
        scannedAt: new Date().toISOString(),
      },
      {
        clientScanId: betaClientScanIds[4],
        qrToken: 'fakePayload.fakeSignature',
        gateId: gateBeta._id,
        scannedAt: new Date().toISOString(),
      },
      {
        clientScanId: betaClientScanIds[5],
        qrToken: tickets[1].qrToken,
        gateId: gateAlpha._id, // Beta is NOT assigned to Gate Alpha!
        scannedAt: new Date().toISOString(),
      },
    ],
  };

  const syncRes = await api('/api/checkin/sync', {
    method: 'POST',
    token: volBetaToken,
    body: syncPayload,
  });
  assert.equal(syncRes.status, 200);
  const { batch } = syncRes.json.data;
  assert.equal(batch.processingStatus, 'completed_with_conflicts');
  assert.deepEqual(batch.summary, {
    total: 6,
    approved: 1,
    skippedDuplicateRetry: 0,
    conflicts: 3,
    rejected: 3,
  });

  // Verify conflict categories stored accurately
  const categories = batch.conflicts.map((c) => c.conflictCategory).sort();
  assert.deepEqual(categories, [
    'already_admitted_online',
    'duplicate_offline_admission',
    'unauthorized_gate',
  ]);

  // Verify attendeeName & gateName snapshots stored on synced ScanLogs
  const syncedTicket1Log = await ScanLog.findOne({
    ticketId: tickets[1].ticketId,
    syncBatchId: batch._id,
    verificationResult: 'approved',
  }).lean();
  assert.equal(syncedTicket1Log.attendeeName, 'Live Guest 2');
  assert.equal(syncedTicket1Log.gateName, 'Gate Beta');

  // Test E: Re-submitting same batchId OR different batchId with same clientScanIds is idempotent
  const repeatBatchRes = await api('/api/checkin/sync', {
    method: 'POST',
    token: volBetaToken,
    body: syncPayload,
  });
  assert.equal(repeatBatchRes.status, 200);
  assert.equal(repeatBatchRes.json.data.batch._id, batch._id);

  const retryNewBatchSameScans = await api('/api/checkin/sync', {
    method: 'POST',
    token: volBetaToken,
    body: {
      eventId: event._id,
      deviceId: 'beta-offline-tablet',
      batchId: crypto.randomUUID(),
      records: syncPayload.records,
    },
  });
  assert.equal(retryNewBatchSameScans.status, 200);
  assert.equal(retryNewBatchSameScans.json.data.batch.summary.skippedDuplicateRetry, 6);
  assert.equal(retryNewBatchSameScans.json.data.batch.summary.approved, 0);

  // 7. Organizer inspects conflicts & real syncStats
  const conflictsRes = await api(`/api/events/${event._id}/conflicts`, { token: orgAToken });
  assert.equal(conflictsRes.status, 200);
  assert.equal(conflictsRes.json.data.conflicts.length, 3);

  for (const conf of conflictsRes.json.data.conflicts) {
    const resolveRes = await api(
      `/api/events/${event._id}/conflicts/${conf.batchMongoId}/${conf._id}/resolve`,
      {
        method: 'PATCH',
        token: orgAToken,
        body: { resolutionNote: `Reviewed ${conf.conflictCategory}` },
      }
    );
    assert.equal(resolveRes.status, 200);
    assert.equal(resolveRes.json.data.conflict.resolved, true);
  }

  // Update event offlinePolicy to 'strict'
  const patchStrict = await api(`/api/events/${event._id}`, {
    method: 'PATCH',
    token: orgAToken,
    body: { offlinePolicy: 'strict' },
  });
  assert.equal(patchStrict.status, 200);
  assert.equal(patchStrict.json.data.event.offlinePolicy, 'strict');

  const analyticsRes = await api(`/api/events/${event._id}/analytics`, { token: orgAToken });
  assert.equal(analyticsRes.status, 200);
  assert.equal(analyticsRes.json.data.summary.pendingOfflineConflicts, 0);
  assert.equal(analyticsRes.json.data.summary.successfulCheckIns, 3);
  assert.equal(analyticsRes.json.data.syncStats.synchronizedCount, 2);
  assert.equal(analyticsRes.json.data.syncStats.rejectedOfflineCount, 5);
  assert.ok(analyticsRes.json.data.syncStats.recentDeviceBatches.length >= 2);

  await new Promise((r) => setTimeout(r, 150));
  const eventTypes = new Set(receivedEvents.map((e) => e.evName));
  assert.ok(eventTypes.has('registration:created'));
  assert.ok(eventTypes.has('scan:logged'));
  assert.ok(eventTypes.has('conflict:detected'));
  assert.ok(eventTypes.has('sync:completed'));
  assert.ok(eventTypes.has('conflict:resolved'));

  orgASocket.close();
});
