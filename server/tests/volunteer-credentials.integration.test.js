import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { getQrKeyPair } from '../src/config/crypto.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { Gate } from '../src/models/Gate.js';
import { User } from '../src/models/User.js';

const TEST_DB_URI = 'mongodb://127.0.0.1:27017/fest_checkin_volunteer_creds_test';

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
  return { status: res.status, json, rawText: text };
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

test('Organizer-created volunteer credentials, bcrypt hashing, login, event/gate isolation & duplicate handling', async () => {
  // 1. Setup Organizer + 2 independent Events + Gates
  const orgRes = await api('/api/auth/register-organizer', {
    method: 'POST',
    body: {
      name: 'Org Manager',
      email: 'org.volcreds@example.com',
      password: 'OrgPassword123!',
      organizationName: 'Summit Ops Group',
    },
  });
  assert.equal(orgRes.status, 201);
  const orgToken = orgRes.json.data.accessToken;
  const orgId = orgRes.json.data.organization._id;

  const now = Date.now();
  const baseEventBody = {
    organizationId: orgId,
    venue: 'Main Arena',
    startTime: new Date(now + 12 * 3600_000).toISOString(),
    endTime: new Date(now + 48 * 3600_000).toISOString(),
    registrationEnd: new Date(now + 24 * 3600_000).toISOString(),
    capacity: 200,
    status: 'published',
  };

  const evt1Res = await api('/api/events', {
    method: 'POST',
    token: orgToken,
    body: { ...baseEventBody, name: 'Event Alpha', gates: ['Main Gate', 'Backstage Gate'] },
  });
  const evt2Res = await api('/api/events', {
    method: 'POST',
    token: orgToken,
    body: { ...baseEventBody, name: 'Event Beta', gates: ['Beta Entrance'] },
  });
  assert.equal(evt1Res.status, 201);
  assert.equal(evt2Res.status, 201);

  const event1 = evt1Res.json.data.event;
  const event2 = evt2Res.json.data.event;
  const [mainGate, backstageGate] = await Gate.find({ eventId: event1._id }).sort({ name: 1 });
  const [betaGate] = await Gate.find({ eventId: event2._id });
  const assignedGate = mainGate.name === 'Main Gate' ? mainGate : backstageGate;
  const forbiddenGate = mainGate.name === 'Main Gate' ? backstageGate : mainGate;

  // Register one attendee on Event 1 so volunteer can verify a real ticket
  const regRes = await api(`/api/registrations/events/${event1._id}`, {
    method: 'POST',
    body: {
      name: 'Test Guest',
      email: 'guest.volcreds@example.com',
      password: 'Password123!',
    },
  });
  assert.equal(regRes.status, 201);
  const qrToken = regRes.json.data.ticket.qrToken;

  // TEST 1–4 & 12: Organizer creates volunteer with explicit password & gate
  const orgSetPassword = 'VolSecret#2026';
  const assignRes = await api(`/api/events/${event1._id}/volunteers`, {
    method: 'POST',
    token: orgToken,
    body: {
      name: 'Volunteer One',
      email: 'volunteer.one@example.com',
      password: orgSetPassword,
      assignedGates: [assignedGate._id],
    },
  });
  assert.equal(assignRes.status, 201);
  assert.equal(assignRes.json.data.accountCreated, true);
  assert.equal(assignRes.json.data.assignment.eventId.name, 'Event Alpha');
  assert.equal(assignRes.json.data.assignment.assignedGates[0]._id, String(assignedGate._id));
  assert.equal(assignRes.rawText.includes(orgSetPassword), false);
  assert.equal(assignRes.rawText.includes('passwordHash'), false);

  // Verify DB stores bcrypt hash and never plaintext password
  const storedUser = await User.findOne({ email: 'volunteer.one@example.com' }).select('+passwordHash');
  assert.ok(storedUser);
  assert.notEqual(storedUser.passwordHash, orgSetPassword);
  assert.ok(storedUser.passwordHash.startsWith('$2'));
  assert.equal(await storedUser.comparePassword(orgSetPassword), true);

  // TEST 10: Wrong password rejected
  const badLogin = await api('/api/auth/login', {
    method: 'POST',
    body: {
      email: 'volunteer.one@example.com',
      password: 'WrongPassword999!',
      portalRole: 'volunteer',
    },
  });
  assert.equal(badLogin.status, 401);

  // TEST 5–8: Volunteer logs in with organizer-created credentials
  const volLogin = await api('/api/auth/login', {
    method: 'POST',
    body: {
      email: 'volunteer.one@example.com',
      password: orgSetPassword,
      portalRole: 'volunteer',
    },
  });
  assert.equal(volLogin.status, 200);
  const volToken = volLogin.json.data.accessToken;

  // Verify /api/auth/me loads assigned event and gate
  const meRes = await api('/api/auth/me', { token: volToken });
  assert.equal(meRes.status, 200);
  assert.equal(meRes.json.data.assignments.length, 1);
  assert.equal(meRes.json.data.assignments[0].eventId._id, event1._id);
  assert.equal(meRes.json.data.assignments[0].assignedGates[0]._id, String(assignedGate._id));

  // Volunteer scans on authorized event + assigned gate -> succeeds
  const okScan = await api('/api/checkin/scan', {
    method: 'POST',
    token: volToken,
    body: {
      eventId: event1._id,
      gateId: assignedGate._id,
      qrToken,
    },
  });
  assert.equal(okScan.status, 200);

  // TEST 9: Volunteer blocked from unauthorized gate, unassigned event, and organizer APIs
  const badGateScan = await api('/api/checkin/scan', {
    method: 'POST',
    token: volToken,
    body: {
      eventId: event1._id,
      gateId: forbiddenGate._id,
      qrToken,
    },
  });
  assert.equal(badGateScan.status, 403);
  assert.equal(badGateScan.json.code, 'VOLUNTEER_GATE_FORBIDDEN');

  const wrongEventGates = await api(`/api/events/${event2._id}/gates`, { token: volToken });
  assert.equal(wrongEventGates.status, 403);
  assert.equal(wrongEventGates.json.code, 'VOLUNTEER_EVENT_FORBIDDEN');

  const forbiddenOrgApi = await api(`/api/events/${event1._id}/volunteers`, { token: volToken });
  assert.equal(forbiddenOrgApi.status, 403);

  // TEST 11: Duplicate & edge-case handling
  // 11a. Duplicate assignment to same event
  const dupSameEvent = await api(`/api/events/${event1._id}/volunteers`, {
    method: 'POST',
    token: orgToken,
    body: {
      name: 'Volunteer One',
      email: 'volunteer.one@example.com',
      password: orgSetPassword,
      assignedGates: [assignedGate._id],
    },
  });
  assert.equal(dupSameEvent.status, 409);
  assert.equal(dupSameEvent.json.code, 'ALREADY_ASSIGNED');

  // 11b. Email belongs to organizer or attendee -> ROLE_CONFLICT
  const roleConflict = await api(`/api/events/${event1._id}/volunteers`, {
    method: 'POST',
    token: orgToken,
    body: {
      name: 'Conflict Attendee',
      email: 'guest.volcreds@example.com',
      password: 'Password123!',
      assignedGates: [assignedGate._id],
    },
  });
  assert.equal(roleConflict.status, 409);
  assert.equal(roleConflict.json.code, 'ROLE_CONFLICT');

  // 11c. Weak password (< 8 chars) rejected
  const weakPwd = await api(`/api/events/${event1._id}/volunteers`, {
    method: 'POST',
    token: orgToken,
    body: {
      name: 'Weak Vol',
      email: 'weak.vol@example.com',
      password: '12345',
      assignedGates: [assignedGate._id],
    },
  });
  assert.equal(weakPwd.status, 400);
  assert.equal(weakPwd.json.code, 'VALIDATION_ERROR');

  // 11d. New volunteer missing password rejected
  const missingPwd = await api(`/api/events/${event1._id}/volunteers`, {
    method: 'POST',
    token: orgToken,
    body: {
      name: 'No Pwd Vol',
      email: 'nopwd.vol@example.com',
      password: '',
      assignedGates: [assignedGate._id],
    },
  });
  assert.equal(missingPwd.status, 400);
  assert.equal(missingPwd.json.code, 'PASSWORD_REQUIRED');

  // 11e. Cross-event gate mismatch rolls back without creating orphan user
  const badCrossGate = await api(`/api/events/${event1._id}/volunteers`, {
    method: 'POST',
    token: orgToken,
    body: {
      name: 'Orphan Prevention Vol',
      email: 'orphan.prevention@example.com',
      password: 'Password123!',
      assignedGates: [betaGate._id],
    },
  });
  assert.equal(badCrossGate.status, 400);
  assert.equal(badCrossGate.json.code, 'INVALID_GATES');
  assert.equal(await User.findOne({ email: 'orphan.prevention@example.com' }), null);

  // 11f. Assigning existing volunteer with onExistingVolunteer='prompt' asks explicitly instead of silently ignoring
  const promptSameOrg = await api(`/api/events/${event2._id}/volunteers`, {
    method: 'POST',
    token: orgToken,
    body: {
      name: 'Volunteer One',
      email: 'volunteer.one@example.com',
      password: 'DifferentPassword999!',
      onExistingVolunteer: 'prompt',
      assignedGates: [betaGate._id],
    },
  });
  assert.equal(promptSameOrg.status, 409);
  assert.equal(promptSameOrg.json.code, 'EXISTING_VOLUNTEER_SAME_ORG');
  assert.equal(promptSameOrg.json.details.canUpdatePassword, true);

  // Explicit 'keep' preserves original password without duplicate user
  const assignEvent2 = await api(`/api/events/${event2._id}/volunteers`, {
    method: 'POST',
    token: orgToken,
    body: {
      name: 'Volunteer One',
      email: 'volunteer.one@example.com',
      password: 'DifferentPassword999!',
      onExistingVolunteer: 'keep',
      assignedGates: [betaGate._id],
    },
  });
  assert.equal(assignEvent2.status, 201);
  assert.equal(assignEvent2.json.data.existingAccountReused, true);
  assert.equal(assignEvent2.json.data.passwordUpdated, false);
  assert.equal(await User.countDocuments({ email: 'volunteer.one@example.com' }), 1);

  const overwrittenCheck = await api('/api/auth/login', {
    method: 'POST',
    body: {
      email: 'volunteer.one@example.com',
      password: 'DifferentPassword999!',
      portalRole: 'volunteer',
    },
  });
  assert.equal(overwrittenCheck.status, 401);

  const originalStillWorks = await api('/api/auth/login', {
    method: 'POST',
    body: {
      email: 'volunteer.one@example.com',
      password: orgSetPassword,
      portalRole: 'volunteer',
    },
  });
  assert.equal(originalStillWorks.status, 200);

  // Explicit password update endpoint updates password cleanly for same-org volunteer
  const assn2Id = assignEvent2.json.data.assignment._id;
  const updatedPwd = 'UpdatedVolPass#2026';
  const pwdPatch = await api(`/api/events/${event2._id}/volunteers/${assn2Id}/password`, {
    method: 'PATCH',
    token: orgToken,
    body: { password: updatedPwd },
  });
  assert.equal(pwdPatch.status, 200);

  const updatedLogin = await api('/api/auth/login', {
    method: 'POST',
    body: {
      email: 'volunteer.one@example.com',
      password: updatedPwd,
      portalRole: 'volunteer',
    },
  });
  assert.equal(updatedLogin.status, 200);

  // Verify Volunteer Management list exposes no password hashes & supports deactivate + remove
  const listRes = await api(`/api/events/${event1._id}/volunteers`, { token: orgToken });
  assert.equal(listRes.status, 200);
  assert.equal(listRes.json.data.volunteers.length, 1);
  assert.equal(listRes.rawText.includes('passwordHash'), false);
  assert.equal(listRes.rawText.includes(orgSetPassword), false);

  const assnId = assignRes.json.data.assignment._id;
  const deactivateRes = await api(`/api/events/${event1._id}/volunteers/${assnId}`, {
    method: 'PATCH',
    token: orgToken,
    body: { isActive: false },
  });
  assert.equal(deactivateRes.status, 200);
  assert.equal(deactivateRes.json.data.assignment.isActive, false);

  const deactivatedAccess = await api(`/api/events/${event1._id}/gates`, { token: volToken });
  assert.equal(deactivatedAccess.status, 403);

  const removeRes = await api(`/api/events/${event1._id}/volunteers/${assnId}`, {
    method: 'DELETE',
    token: orgToken,
  });
  assert.equal(removeRes.status, 200);

  const listAfterDelete = await api(`/api/events/${event1._id}/volunteers`, { token: orgToken });
  assert.equal(listAfterDelete.status, 200);
  assert.equal(listAfterDelete.json.data.volunteers.length, 0);
});
