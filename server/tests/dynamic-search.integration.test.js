import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { getQrKeyPair } from '../src/config/crypto.js';
import { connectDB, disconnectDB } from '../src/config/db.js';

const TEST_DB_URI = 'mongodb://127.0.0.1:27017/fest_checkin_dynamic_search_test';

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

test('Organizer-driven dynamic event search, multi-org isolation, ticket issuance, and registration closure', async () => {
  // TEST 1: Organizer 1 creates and publishes an event with a custom organizer-defined name
  const org1Res = await api('/api/auth/register-organizer', {
    method: 'POST',
    body: {
      name: 'Organizing Lead Alpha',
      email: 'lead.alpha@example.com',
      password: 'Password123!',
      organizationName: 'Horizon Robotics Club',
    },
  });
  assert.equal(org1Res.status, 201);
  const org1Token = org1Res.json.data.accessToken;
  const org1Id = org1Res.json.data.organization._id;

  const now = Date.now();
  const evt1Res = await api('/api/events', {
    method: 'POST',
    token: org1Token,
    body: {
      organizationId: org1Id,
      name: 'Autonomous Robotics Expo',
      organizerName: 'Horizon Robotics Team',
      category: '',
      description: 'Annual robotics showcase open to builders.',
      venue: 'Pavilion Hall B',
      startTime: new Date(now + 24 * 3600_000).toISOString(),
      endTime: new Date(now + 36 * 3600_000).toISOString(),
      registrationEnd: new Date(now + 20 * 3600_000).toISOString(),
      capacity: 150,
      customFields: [
        { key: 'phone', label: 'Contact Phone', type: 'phone', required: true },
        { key: 'affiliation', label: 'Organization / Team', type: 'text', required: false },
      ],
      gates: ['North Entrance'],
      status: 'published',
    },
  });
  assert.equal(evt1Res.status, 201);
  const evt1 = evt1Res.json.data.event;

  // TEST 2: Different organizer creates an independent event
  const org2Res = await api('/api/auth/register-organizer', {
    method: 'POST',
    body: {
      name: 'Organizing Lead Beta',
      email: 'lead.beta@example.com',
      password: 'Password123!',
      organizationName: 'Acoustic Collective',
    },
  });
  assert.equal(org2Res.status, 201);
  const org2Token = org2Res.json.data.accessToken;
  const org2Id = org2Res.json.data.organization._id;

  const evt2Res = await api('/api/events', {
    method: 'POST',
    token: org2Token,
    body: {
      organizationId: org2Id,
      name: 'Acoustic Evening Showcase',
      category: 'Live Music',
      venue: 'Garden Amphitheater',
      startTime: new Date(now + 48 * 3600_000).toISOString(),
      endTime: new Date(now + 54 * 3600_000).toISOString(),
      registrationEnd: new Date(now + 40 * 3600_000).toISOString(),
      capacity: 80,
      gates: ['Main Gate'],
      status: 'published',
    },
  });
  assert.equal(evt2Res.status, 201);
  const evt2 = evt2Res.json.data.event;

  // Draft event must NEVER appear in search results
  await api('/api/events', {
    method: 'POST',
    token: org2Token,
    body: {
      organizationId: org2Id,
      name: 'Secret Draft Robotics Preview',
      venue: 'Private Lab',
      startTime: new Date(now + 48 * 3600_000).toISOString(),
      endTime: new Date(now + 52 * 3600_000).toISOString(),
      registrationEnd: new Date(now + 40 * 3600_000).toISOString(),
      capacity: 30,
      status: 'draft',
    },
  });

  // Search for event 1 (exact & privacy verification)
  const search1 = await api('/api/events/public/search?q=Autonomous%20Robotics%20Expo');
  assert.equal(search1.status, 200);
  assert.equal(search1.json.data.events.length, 1);
  assert.equal(search1.json.data.events[0]._id, evt1._id);
  assert.equal(search1.json.data.events[0].organizerName, 'Horizon Robotics Team');
  assert.equal(search1.json.data.events[0].createdBy, undefined);

  // Search for event 2 dynamically created by organizer 2
  const search2 = await api('/api/events/public/search?q=Acoustic%20Evening');
  assert.equal(search2.status, 200);
  assert.equal(search2.json.data.events.length, 1);
  assert.equal(search2.json.data.events[0]._id, evt2._id);
  assert.equal(search2.json.data.events[0].organizerName, 'Acoustic Collective');

  // TEST 3: Nonexistent event & blank search return zero results
  const nonexistent = await api('/api/events/public/search?q=DoesNotExistAtAll123');
  assert.equal(nonexistent.status, 200);
  assert.equal(nonexistent.json.data.events.length, 0);

  const blankSearch = await api('/api/events/public/search?q=%20%20%20');
  assert.equal(blankSearch.status, 200);
  assert.equal(blankSearch.json.data.events.length, 0);

  // TEST 4: Uppercase, lowercase, partial, extra whitespace, and draft exclusion
  const fuzzySearch = await api('/api/events/public/search?q=%20%20ROBOTICS%20%20%20expo%20');
  assert.equal(fuzzySearch.status, 200);
  assert.equal(fuzzySearch.json.data.events.length, 1);
  assert.equal(fuzzySearch.json.data.events[0]._id, evt1._id);

  const partialDraftCheck = await api('/api/events/public/search?q=robotics');
  assert.equal(partialDraftCheck.status, 200);
  assert.equal(
    partialDraftCheck.json.data.events.some((e) => e.name.includes('Secret Draft')),
    false
  );

  // TEST 5: Complete registration for selected event -> signed QR ticket tied to evt1._id
  const regRes = await api(`/api/registrations/events/${evt1._id}`, {
    method: 'POST',
    body: {
      name: 'Riya Sharma',
      email: 'riya.dynamic@example.com',
      password: 'Password123!',
      phone: '+15551234567',
      customResponses: { phone: '+15551234567', affiliation: 'Open Robotics' },
    },
  });
  assert.equal(regRes.status, 201);
  assert.equal(String(regRes.json.data.ticket.eventId), evt1._id);
  assert.ok(regRes.json.data.ticket.qrToken.includes('.'));

  // TEST 6: Close registration on evt2 -> excluded from search and rejects direct registration
  const closeRes = await api(`/api/events/${evt2._id}`, {
    method: 'PATCH',
    token: org2Token,
    body: { registrationSettings: { registrationOpen: false } },
  });
  assert.equal(closeRes.status, 200);

  const searchAfterClose = await api('/api/events/public/search?q=Acoustic%20Evening');
  assert.equal(searchAfterClose.status, 200);
  assert.equal(searchAfterClose.json.data.events.length, 0);

  const blockedReg = await api(`/api/registrations/events/${evt2._id}`, {
    method: 'POST',
    body: {
      name: 'Blocked Guest',
      email: 'blocked@example.com',
      password: 'Password123!',
    },
  });
  assert.equal(blockedReg.status, 400);
  assert.equal(blockedReg.json.code, 'REGISTRATION_PAUSED');

  // TEST 7: Validation returns readable message for < 8 char organizer password
  const shortPwdOrg = await api('/api/auth/register-organizer', {
    method: 'POST',
    body: {
      name: 'SVNIT',
      email: 'shortpwd@example.com',
      password: '123456',
      organizationName: 'Cultural fest',
    },
  });
  assert.equal(shortPwdOrg.status, 400);
  assert.equal(shortPwdOrg.json.code, 'VALIDATION_ERROR');
  assert.match(shortPwdOrg.json.message, /at least 8 characters/i);

  // TEST 8: Organizer testing registration in the same browser tab gets an attendee session cleanly
  const sameBrowserReg = await api(`/api/registrations/events/${evt1._id}`, {
    method: 'POST',
    token: org1Token,
    body: {
      name: 'Devanshi Attendee',
      email: 'devanshi.att@example.com',
      password: 'Password123!',
      customResponses: { phone: '+15550001111' },
    },
  });
  assert.equal(sameBrowserReg.status, 201);
  assert.ok(sameBrowserReg.json.data.session?.accessToken);
  assert.equal(sameBrowserReg.json.data.session.user.role, 'attendee');
});
