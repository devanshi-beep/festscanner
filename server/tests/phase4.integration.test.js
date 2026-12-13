import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { getQrKeyPair } from '../src/config/crypto.js';
import { connectDB, disconnectDB } from '../src/config/db.js';

const TEST_DB_URI = 'mongodb://127.0.0.1:27017/fest_checkin_phase4_test';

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
  if (contentType.includes('application/pdf')) {
    const buf = Buffer.from(await res.arrayBuffer());
    return { status: res.status, contentType, buffer: buf };
  }

  const text = await res.text();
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

test('Phase 4: Multi-category events, shareable slug registration, zero-PII Ed25519 QR, email & PDF download', async () => {
  // 1. Register Organizer managing 4 different event types
  const orgRes = await api('/api/auth/register-organizer', {
    method: 'POST',
    body: {
      name: 'Universal Organizer',
      email: 'org@eventshub.io',
      password: 'Password123!',
      organizationName: 'EventsHub Live',
    },
  });
  assert.equal(orgRes.status, 201);
  const orgToken = orgRes.json.data.accessToken;
  const orgId = orgRes.json.data.organization._id;

  const now = Date.now();
  const futureStart = new Date(now + 24 * 3600_000).toISOString();
  const futureEnd = new Date(now + 72 * 3600_000).toISOString();
  const regOpenEnd = new Date(now + 48 * 3600_000).toISOString();

  // Event 1: College Fest
  const festRes = await api('/api/events', {
    method: 'POST',
    token: orgToken,
    body: {
      organizationId: orgId,
      name: 'Spring Tech Fest',
      category: 'college_fest',
      venue: 'Campus Main Grounds',
      startTime: futureStart,
      endTime: futureEnd,
      registrationEnd: regOpenEnd,
      capacity: 100,
      customFields: [
        { key: 'department', label: 'Department', type: 'text', required: true },
        { key: 'enrollment', label: 'Enrollment No.', type: 'text', required: true },
      ],
      ticketBranding: { accentColor: '#FFC857', logo: 'FEST' },
      ticketConfig: { entryInstructions: 'Carry college photo ID card.' },
    },
  });
  assert.equal(festRes.status, 201);
  const festEvent = festRes.json.data.event;

  // Event 2: Concert
  const concertRes = await api('/api/events', {
    method: 'POST',
    token: orgToken,
    body: {
      organizationId: orgId,
      name: 'Midnight Indie Concert',
      category: 'concert',
      banner: 'https://example.com/concert-banner.jpg',
      venue: 'Arena Amphitheatre',
      startTime: futureStart,
      endTime: futureEnd,
      registrationEnd: regOpenEnd,
      capacity: 2,
      customFields: [
        { key: 'zone', label: 'Standing Zone', type: 'select', required: true, options: ['GA', 'VIP'] },
      ],
      ticketBranding: { accentColor: '#B8A9FF', logo: 'ARENA' },
    },
  });
  assert.equal(concertRes.status, 201);
  const concertEvent = concertRes.json.data.event;

  // Event 3: Workshop
  const workshopRes = await api('/api/events', {
    method: 'POST',
    token: orgToken,
    body: {
      organizationId: orgId,
      name: 'Rust Systems Workshop',
      category: 'workshop',
      venue: 'Studio Lab 4',
      startTime: futureStart,
      endTime: futureEnd,
      registrationEnd: regOpenEnd,
      capacity: 30,
      customFields: [
        { key: 'experience', label: 'Experience', type: 'text', required: true },
      ],
      ticketBranding: { accentColor: '#B5D4FF' },
    },
  });
  assert.equal(workshopRes.status, 201);
  const workshopEvent = workshopRes.json.data.event;

  // Event 4: Small Private Event (multi-ticket per email allowed)
  const privateRes = await api('/api/events', {
    method: 'POST',
    token: orgToken,
    body: {
      organizationId: orgId,
      name: 'Founders Private Mixer',
      category: 'private_party',
      venue: 'Rooftop Lounge',
      startTime: futureStart,
      endTime: futureEnd,
      registrationEnd: regOpenEnd,
      capacity: 20,
      registrationSettings: { preventDuplicateEmail: false },
      ticketBranding: { accentColor: '#DCECD8' },
    },
  });
  assert.equal(privateRes.status, 201);
  const privateEvent = privateRes.json.data.event;

  // 2. Shareable registration URL lookup by slug works for each event
  const concertPublic = await api(`/api/events/public/${concertEvent.slug}`);
  assert.equal(concertPublic.status, 200);
  assert.equal(concertPublic.json.data.event.name, 'Midnight Indie Concert');
  assert.equal(concertPublic.json.data.event.customFields[0].key, 'zone');
  assert.equal(concertPublic.json.data.registrationState, 'open');

  // 3. Register for all 4 event categories with their distinct custom fields
  const festReg = await api(`/api/registrations/events/${festEvent._id}`, {
    method: 'POST',
    body: {
      name: 'Asha Verma',
      email: 'asha@uni.edu',
      password: 'Password123!',
      customResponses: { department: 'CSE', enrollment: 'CS26-019' },
    },
  });
  assert.equal(festReg.status, 201);
  assert.equal(festReg.json.data.emailNotification.recipient, 'asha@uni.edu');

  const concertReg = await api(`/api/registrations/events/${concertEvent._id}`, {
    method: 'POST',
    body: {
      name: 'Kabir Guest',
      email: 'kabir@music.com',
      password: 'Password123!',
      customResponses: { zone: 'VIP' },
    },
  });
  assert.equal(concertReg.status, 201);
  const concertTicket = concertReg.json.data.ticket;
  const concertAttendeeToken = concertReg.json.data.session.accessToken;

  const workshopReg = await api(`/api/registrations/events/${workshopEvent._id}`, {
    method: 'POST',
    body: {
      name: 'Nikhil Dev',
      email: 'nikhil@dev.io',
      customResponses: { experience: 'Intermediate' },
    },
  });
  assert.equal(workshopReg.status, 201);

  // Small private event allows duplicate email when preventDuplicateEmail === false
  const privReg1 = await api(`/api/registrations/events/${privateEvent._id}`, {
    method: 'POST',
    body: { name: 'Host Guest 1', email: 'host@party.io' },
  });
  const privReg2 = await api(`/api/registrations/events/${privateEvent._id}`, {
    method: 'POST',
    body: { name: 'Host Guest 2', email: 'host@party.io' },
  });
  assert.equal(privReg1.status, 201);
  assert.equal(privReg2.status, 201);
  assert.notEqual(privReg1.json.data.ticket.ticketId, privReg2.json.data.ticket.ticketId);

  // Duplicate email still blocked on Concert (preventDuplicateEmail: true)
  const dupConcert = await api(`/api/registrations/events/${concertEvent._id}`, {
    method: 'POST',
    body: {
      name: 'Kabir Dup',
      email: 'kabir@music.com',
      customResponses: { zone: 'GA' },
    },
  });
  assert.equal(dupConcert.status, 409);

  // 4. Verify QR payload claims contain NO personal attendee PII & valid Ed25519 signature
  const [payloadB64, sigB64] = concertTicket.qrToken.split('.');
  const decodedClaims = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  assert.equal(decodedClaims.v, 1);
  assert.equal(decodedClaims.tid, concertTicket.ticketId);
  assert.equal(decodedClaims.eid, concertEvent._id);
  assert.ok(decodedClaims.iat > 0);
  assert.ok(decodedClaims.exp > decodedClaims.iat);
  assert.equal(decodedClaims.email, undefined);
  assert.equal(decodedClaims.name, undefined);

  // Public key endpoint verifies signature independently
  const pubRes = await api('/api/checkin/public-key', { token: orgToken });
  assert.equal(pubRes.status, 200);
  const publicKeyObj = crypto.createPublicKey({
    key: Buffer.from(pubRes.json.data.publicKeySpkiBase64, 'base64'),
    format: 'der',
    type: 'spki',
  });
  assert.equal(
    crypto.verify(null, Buffer.from(payloadB64, 'utf8'), publicKeyObj, Buffer.from(sigB64, 'base64url')),
    true
  );

  // 5. Fake, modified, and cross-event QR codes all fail verification
  const fakeQr = `${Buffer.from(JSON.stringify({ v: 1, tid: 'TKT-FAKE-999', eid: concertEvent._id, iat: 1, exp: 9999999999 })).toString('base64url')}.invalid_sig`;
  const fakeScan = await api('/api/checkin/scan', {
    method: 'POST',
    token: orgToken,
    body: { eventId: concertEvent._id, qrToken: fakeQr },
  });
  assert.equal(fakeScan.status, 400);
  assert.equal(fakeScan.json.data.result, 'rejected_invalid');

  // Modified payload with original signature fails
  const modifiedPayload = Buffer.from(
    JSON.stringify({ ...decodedClaims, tid: 'TKT-HACK-001' }),
    'utf8'
  ).toString('base64url');
  const modifiedScan = await api('/api/checkin/scan', {
    method: 'POST',
    token: orgToken,
    body: { eventId: concertEvent._id, qrToken: `${modifiedPayload}.${sigB64}` },
  });
  assert.equal(modifiedScan.status, 400);
  assert.equal(modifiedScan.json.data.result, 'rejected_invalid');

  // Concert ticket scanned at College Fest fails cross-event check
  const crossEventScan = await api('/api/checkin/scan', {
    method: 'POST',
    token: orgToken,
    body: { eventId: festEvent._id, qrToken: concertTicket.qrToken },
  });
  assert.equal(crossEventScan.status, 403);
  assert.equal(crossEventScan.json.data.result, 'rejected_wrong_event');

  // Valid concert ticket succeeds at Concert event
  const validScan = await api('/api/checkin/scan', {
    method: 'POST',
    token: orgToken,
    body: { eventId: concertEvent._id, qrToken: concertTicket.qrToken },
  });
  assert.equal(validScan.status, 200);
  assert.equal(validScan.json.data.approved, true);

  // 6. Downloadable PDF ticket generation
  const pdfRes = await api(`/api/tickets/${concertTicket._id}/pdf`, {
    token: concertAttendeeToken,
  });
  assert.equal(pdfRes.status, 200);
  assert.match(pdfRes.contentType, /application\/pdf/);
  assert.equal(pdfRes.buffer.subarray(0, 5).toString('ascii'), '%PDF-');
  assert.ok(pdfRes.buffer.length > 1000);
});
