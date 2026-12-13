import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { getQrKeyPair } from '../src/config/crypto.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { Gate } from '../src/models/Gate.js';
import { PasswordResetOtp } from '../src/models/PasswordResetOtp.js';
import { Ticket } from '../src/models/Ticket.js';
import { User } from '../src/models/User.js';
import { VolunteerResetRequest } from '../src/models/VolunteerResetRequest.js';

const TEST_DB_URI = 'mongodb://127.0.0.1:27017/fest_checkin_password_recovery_test';

let server;
let baseUrl;
let smtpServer;
let smtpPort;
let smtpRejectNext = false;
const capturedEmails = [];

function startLocalSmtpServer() {
  return new Promise((resolve) => {
    smtpServer = net.createServer((socket) => {
      socket.setEncoding('utf8');
      let state = 'CMD';
      let buffer = '';
      let currentMail = { from: '', to: [], raw: '' };

      socket.write('220 localhost ESMTP FestCheckInTest\r\n');

      socket.on('data', (chunk) => {
        buffer += chunk;

        while (true) {
          if (state === 'DATA') {
            const endIdx = buffer.indexOf('\r\n.\r\n');
            if (endIdx === -1) break;
            currentMail.raw = buffer.slice(0, endIdx);
            buffer = buffer.slice(endIdx + 5);
            state = 'CMD';

            if (smtpRejectNext) {
              smtpRejectNext = false;
              socket.write('554 5.7.1 Simulated SMTP delivery failure\r\n');
            } else {
              capturedEmails.push({
                ...currentMail,
                receivedAt: new Date(),
              });
              socket.write('250 2.0.0 OK queued\r\n');
            }
            continue;
          }

          const lineEnd = buffer.indexOf('\r\n');
          if (lineEnd === -1) break;
          const line = buffer.slice(0, lineEnd);
          buffer = buffer.slice(lineEnd + 2);
          const upper = line.toUpperCase();

          if (upper.startsWith('EHLO')) {
            socket.write('250-localhost\r\n250 SIZE 10485760\r\n');
          } else if (upper.startsWith('HELO')) {
            socket.write('250 localhost\r\n');
          } else if (upper.startsWith('MAIL FROM:')) {
            currentMail = { from: line.slice(10).trim(), to: [], raw: '' };
            socket.write('250 2.1.0 Ok\r\n');
          } else if (upper.startsWith('RCPT TO:')) {
            currentMail.to.push(line.slice(8).trim());
            socket.write('250 2.1.5 Ok\r\n');
          } else if (upper === 'DATA') {
            state = 'DATA';
            socket.write('354 End data with <CR><LF>.<CR><LF>\r\n');
          } else if (upper === 'RSET') {
            currentMail = { from: '', to: [], raw: '' };
            socket.write('250 2.0.0 Ok\r\n');
          } else if (upper === 'NOOP') {
            socket.write('250 2.0.0 Ok\r\n');
          } else if (upper === 'QUIT') {
            socket.write('221 2.0.0 Bye\r\n');
            socket.end();
            break;
          } else {
            socket.write('250 2.0.0 Ok\r\n');
          }
        }
      });
    });

    smtpServer.listen(0, '127.0.0.1', () => {
      smtpPort = smtpServer.address().port;
      resolve();
    });
  });
}

function extractOtpFromEmail(rawEmail) {
  const splitIdx = rawEmail.search(/\r?\n\r?\n/);
  const body = splitIdx >= 0 ? rawEmail.slice(splitIdx) : rawEmail;
  const normalized = body.replace(/=\r?\n/g, '').replace(/=3D/g, '=');
  const match = normalized.match(/\b(\d{6})\b/);
  return match ? match[1] : null;
}

function decodeRfcEmail(rawEmail) {
  const unfolded = rawEmail.replace(/\r?\n[ \t]+/g, ' ').replace(/=\r?\n/g, '');
  return unfolded.replace(/=\?UTF-8\?([QB])\?([^?]+)\?=/gi, (_, enc, payload) => {
    if (enc.toUpperCase() === 'B') {
      return Buffer.from(payload, 'base64').toString('utf8');
    }
    return payload
      .replace(/_/g, ' ')
      .replace(/=([0-9A-F]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  });
}

async function api(path, { method = 'GET', token, cookie, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (cookie) headers.Cookie = cookie;

  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const rawText = await res.text();
  let json = null;
  try {
    json = JSON.parse(rawText);
  } catch {
    json = rawText;
  }

  const setCookieHeader =
    typeof res.headers.getSetCookie === 'function'
      ? res.headers.getSetCookie()
      : res.headers.get('set-cookie')
        ? [res.headers.get('set-cookie')]
        : [];

  return { status: res.status, json, rawText, setCookies: setCookieHeader };
}

test.before(async () => {
  process.env.NODE_ENV = 'test';
  getQrKeyPair();
  await startLocalSmtpServer();

  process.env.SMTP_HOST = '127.0.0.1';
  process.env.SMTP_PORT = String(smtpPort);
  process.env.SMTP_SECURE = 'false';
  process.env.SMTP_USER = '';
  process.env.SMTP_PASS = '';
  process.env.SMTP_FROM = 'FEST CHECK-IN <no-reply@festcheckin.local>';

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
  if (smtpServer) {
    await new Promise((resolve) => smtpServer.close(resolve));
  }
  await mongoose.connection.dropDatabase();
  await disconnectDB();
});

test('TESTS A-E: Complete OTP recovery, SMTP rollback, security & organizer-controlled volunteer reset', async () => {
  const now = Date.now();

  // =========================================================================
  // SETUP: Two independent organizations/events to also test cross-org safety
  // =========================================================================
  const orgRes = await api('/api/auth/register-organizer', {
    method: 'POST',
    body: {
      name: 'Main Organizer',
      email: 'org.recovery@example.com',
      password: 'OrgInitial#2026',
      organizationName: 'Horizon Events',
    },
  });
  assert.equal(orgRes.status, 201);
  let orgToken = orgRes.json.data.accessToken;
  const orgId = orgRes.json.data.organization._id;
  const orgCookie = orgRes.setCookies[0]?.split(';')[0];
  assert.ok(orgCookie, 'Expected refresh cookie on organizer registration');

  const otherOrgRes = await api('/api/auth/register-organizer', {
    method: 'POST',
    body: {
      name: 'Other Organizer',
      email: 'other.org@example.com',
      password: 'OtherOrg#2026',
      organizationName: 'Other Org Ltd',
    },
  });
  assert.equal(otherOrgRes.status, 201);
  const otherOrgToken = otherOrgRes.json.data.accessToken;

  const eventRes = await api('/api/events', {
    method: 'POST',
    token: orgToken,
    body: {
      organizationId: orgId,
      name: 'Global Summit Expo',
      category: 'Conference',
      venue: 'Hall A',
      startTime: new Date(now + 12 * 3600_000).toISOString(),
      endTime: new Date(now + 48 * 3600_000).toISOString(),
      registrationEnd: new Date(now + 24 * 3600_000).toISOString(),
      capacity: 150,
      status: 'published',
      gates: ['North Gate', 'VIP Gate'],
    },
  });
  assert.equal(eventRes.status, 201);
  const eventId = eventRes.json.data.event._id;
  const gates = await Gate.find({ eventId }).sort({ name: 1 });
  const northGate = gates.find((g) => g.name === 'North Gate');
  assert.ok(northGate);

  // =========================================================================
  // TEST A: ORGANIZER PASSWORD RECOVERY + SMTP FAILURE ROLLBACK
  // =========================================================================
  // A1. When SMTP delivery fails, OTP request must return 503 EMAIL_DELIVERY_FAILED and rollback OTP doc
  smtpRejectNext = true;
  const smtpFailRes = await api('/api/auth/forgot-password/request-otp', {
    method: 'POST',
    body: { email: 'org.recovery@example.com', portalRole: 'organizer' },
  });
  assert.equal(smtpFailRes.status, 503);
  assert.equal(smtpFailRes.json.code, 'EMAIL_DELIVERY_FAILED');
  assert.equal(
    await PasswordResetOtp.countDocuments({ email: 'org.recovery@example.com', portalRole: 'organizer' }),
    0,
    'Failed SMTP send must delete uncommitted OTP record so cooldown does not block retry'
  );

  // A2. Real SMTP OTP delivery works
  const beforeOrgMailCount = capturedEmails.length;
  const reqOrgOtpRes = await api('/api/auth/forgot-password/request-otp', {
    method: 'POST',
    body: { email: 'org.recovery@example.com', portalRole: 'organizer' },
  });
  assert.equal(reqOrgOtpRes.status, 200);
  assert.equal(
    reqOrgOtpRes.json.message,
    'If this email is registered, a verification code will be sent to your email.'
  );
  assert.equal(capturedEmails.length, beforeOrgMailCount + 1);

  const orgOtpEmail = capturedEmails.at(-1);
  const decodedOrgRaw = decodeRfcEmail(orgOtpEmail.raw);
  assert.ok(orgOtpEmail.to.some((addr) => addr.includes('org.recovery@example.com')));
  assert.ok(
    /Subject:.*FEST CHECK-IN.*Password Reset/i.test(decodedOrgRaw),
    `Unexpected Subject in email: ${decodedOrgRaw.slice(0, 400)}`
  );
  assert.ok(
    /expires in 5 minutes/i.test(decodedOrgRaw),
    `Missing 5-minute expiry text in email: ${decodedOrgRaw.slice(0, 600)}`
  );
  const orgOtp = extractOtpFromEmail(orgOtpEmail.raw);
  assert.ok(orgOtp && /^\d{6}$/.test(orgOtp), 'OTP email must contain a 6-digit code');

  // Verify hashed OTP in DB is NOT equal to plaintext OTP
  const storedOtpDoc = await PasswordResetOtp.findOne({
    email: 'org.recovery@example.com',
    portalRole: 'organizer',
  }).select('+otpHash');
  assert.ok(storedOtpDoc);
  assert.notEqual(storedOtpDoc.otpHash, orgOtp);

  // A3. Verify OTP -> get single-use resetToken
  const verifyOrgOtpRes = await api('/api/auth/forgot-password/verify-otp', {
    method: 'POST',
    body: {
      email: 'org.recovery@example.com',
      otp: orgOtp,
      portalRole: 'organizer',
    },
  });
  assert.equal(verifyOrgOtpRes.status, 200);
  const orgResetToken = verifyOrgOtpRes.json.data.resetToken;
  assert.ok(orgResetToken);

  // Reusing same OTP immediately must fail (single-use)
  const reuseOrgOtpRes = await api('/api/auth/forgot-password/verify-otp', {
    method: 'POST',
    body: {
      email: 'org.recovery@example.com',
      otp: orgOtp,
      portalRole: 'organizer',
    },
  });
  assert.equal(reuseOrgOtpRes.status, 400);

  // A4. Complete password reset
  const newOrgPassword = 'OrgRecovered#999';
  const resetOrgRes = await api('/api/auth/forgot-password/reset-password', {
    method: 'POST',
    body: {
      resetToken: orgResetToken,
      newPassword: newOrgPassword,
      confirmPassword: newOrgPassword,
    },
  });
  assert.equal(resetOrgRes.status, 200);
  assert.equal(
    resetOrgRes.json.message,
    'Your password has been successfully updated. You can now log in using your new password.'
  );

  // Single-use resetToken cannot be reused
  const reuseResetTokenRes = await api('/api/auth/forgot-password/reset-password', {
    method: 'POST',
    body: {
      resetToken: orgResetToken,
      newPassword: 'AnotherPassword#888',
      confirmPassword: 'AnotherPassword#888',
    },
  });
  assert.equal(reuseResetTokenRes.status, 400);

  // Old refresh session revoked after reset
  const refreshAfterReset = await api('/api/auth/refresh', {
    method: 'POST',
    cookie: orgCookie,
  });
  assert.equal(refreshAfterReset.status, 401);

  // Old password rejected, new password succeeds, events & organization preserved
  const oldOrgLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'org.recovery@example.com', password: 'OrgInitial#2026', portalRole: 'organizer' },
  });
  assert.equal(oldOrgLogin.status, 401);

  const newOrgLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'org.recovery@example.com', password: newOrgPassword, portalRole: 'organizer' },
  });
  assert.equal(newOrgLogin.status, 200);
  assert.equal(newOrgLogin.json.data.user.role, 'organizer');
  orgToken = newOrgLogin.json.data.accessToken;

  const orgEventsAfterReset = await api('/api/events/my', { token: orgToken });
  assert.equal(orgEventsAfterReset.status, 200);
  assert.equal(orgEventsAfterReset.json.data.events.length, 1);
  assert.equal(orgEventsAfterReset.json.data.events[0]._id, eventId);

  // =========================================================================
  // TEST B: ATTENDEE PASSWORD RECOVERY (PRESERVES REGISTRATION & QR TICKET)
  // =========================================================================
  const regRes = await api(`/api/registrations/events/${eventId}`, {
    method: 'POST',
    body: {
      name: 'Recoverable Attendee',
      email: 'attendee.recovery@example.com',
      password: 'AttInitial#123',
    },
  });
  assert.equal(regRes.status, 201);
  const originalTicketId = regRes.json.data.ticket.ticketId;
  const originalQrToken = regRes.json.data.ticket.qrToken;

  const attReqOtpRes = await api('/api/auth/forgot-password/request-otp', {
    method: 'POST',
    body: { email: 'attendee.recovery@example.com', portalRole: 'attendee' },
  });
  assert.equal(attReqOtpRes.status, 200);
  const attOtp = extractOtpFromEmail(capturedEmails.at(-1).raw);
  assert.ok(attOtp);

  const attVerifyRes = await api('/api/auth/forgot-password/verify-otp', {
    method: 'POST',
    body: { email: 'attendee.recovery@example.com', otp: attOtp, portalRole: 'attendee' },
  });
  assert.equal(attVerifyRes.status, 200);

  const newAttPassword = 'AttRecovered#456';
  const attResetRes = await api('/api/auth/forgot-password/reset-password', {
    method: 'POST',
    body: {
      resetToken: attVerifyRes.json.data.resetToken,
      newPassword: newAttPassword,
      confirmPassword: newAttPassword,
    },
  });
  assert.equal(attResetRes.status, 200);

  const attOldLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'attendee.recovery@example.com', password: 'AttInitial#123', portalRole: 'attendee' },
  });
  assert.equal(attOldLogin.status, 401);

  const attNewLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'attendee.recovery@example.com', password: newAttPassword, portalRole: 'attendee' },
  });
  assert.equal(attNewLogin.status, 200);

  const myTicketsRes = await api('/api/tickets/my', {
    token: attNewLogin.json.data.accessToken,
  });
  assert.equal(myTicketsRes.status, 200);
  assert.equal(myTicketsRes.json.data.tickets.length, 1);
  assert.equal(myTicketsRes.json.data.tickets[0].ticketId, originalTicketId);
  assert.equal(myTicketsRes.json.data.tickets[0].qrToken, originalQrToken);

  // =========================================================================
  // TEST C: VOLUNTEER PASSWORD RESET WORKFLOW (ORGANIZER CONTROLLED)
  // =========================================================================
  const assignVolRes = await api(`/api/events/${eventId}/volunteers`, {
    method: 'POST',
    token: orgToken,
    body: {
      name: 'Gate Staff Volunteer',
      email: 'volunteer.recovery@example.com',
      password: 'VolInitial#111',
      assignedGates: [northGate._id],
    },
  });
  assert.equal(assignVolRes.status, 201);
  const assignmentId = assignVolRes.json.data.assignment._id;

  // C1. Volunteer cannot self-reset via attendee/organizer OTP endpoint (anti-enumeration 200 + 0 emails dispatched)
  const emailCountBeforeVolOtp = capturedEmails.length;
  const volBypassAttempt = await api('/api/auth/forgot-password/request-otp', {
    method: 'POST',
    body: { email: 'volunteer.recovery@example.com', portalRole: 'attendee' },
  });
  assert.equal(volBypassAttempt.status, 200);
  assert.equal(capturedEmails.length, emailCountBeforeVolOtp, 'Volunteer must never receive self-service OTP');

  // C2. Volunteer submits password reset request to organizer
  const volReqResetRes = await api('/api/auth/volunteer/request-reset', {
    method: 'POST',
    body: { email: 'volunteer.recovery@example.com' },
  });
  assert.equal(volReqResetRes.status, 200);
  assert.equal(
    volReqResetRes.json.message,
    'Your password reset request has been sent to your event organizer. You will receive your new login credentials once the organizer approves the request.'
  );

  // Duplicate spam submission returns same message without creating duplicate pending requests
  const volSpamReqRes = await api('/api/auth/volunteer/request-reset', {
    method: 'POST',
    body: { email: 'volunteer.recovery@example.com' },
  });
  assert.equal(volSpamReqRes.status, 200);
  assert.equal(
    await VolunteerResetRequest.countDocuments({ requestedEmail: 'volunteer.recovery@example.com', status: 'pending' }),
    1
  );

  // C3. Organizer sees "pending" badge metadata in event volunteer list
  const volListBefore = await api(`/api/events/${eventId}/volunteers`, { token: orgToken });
  assert.equal(volListBefore.status, 200);
  assert.equal(volListBefore.json.data.volunteers[0].passwordResetStatus, 'pending');
  assert.ok(volListBefore.json.data.volunteers[0].passwordResetRequestedAt);

  // Security check: Unauthorized other organizer CANNOT reset this volunteer's password
  const crossOrgResetRes = await api(`/api/events/${eventId}/volunteers/${assignmentId}/password`, {
    method: 'PATCH',
    token: otherOrgToken,
    body: { password: 'HijackedPassword#99' },
  });
  assert.equal(crossOrgResetRes.status, 403);

  // C4. Authorized organizer resets volunteer password with temporary password
  const tempVolPassword = 'TempVol#2026Pass';
  const orgResetVolRes = await api(`/api/events/${eventId}/volunteers/${assignmentId}/password`, {
    method: 'PATCH',
    token: orgToken,
    body: {
      password: tempVolPassword,
      confirmPassword: tempVolPassword,
    },
  });
  assert.equal(orgResetVolRes.status, 200);
  assert.equal(orgResetVolRes.json.data.mustChangePassword, true);
  assert.equal(orgResetVolRes.rawText.includes(tempVolPassword), false, 'API response must never leak temp password back');
  assert.equal(orgResetVolRes.rawText.includes('passwordHash'), false);

  // Request status becomes resolved & lastPasswordResetAt populated
  const volListAfter = await api(`/api/events/${eventId}/volunteers`, { token: orgToken });
  assert.equal(volListAfter.json.data.volunteers[0].passwordResetStatus, 'resolved');
  assert.ok(volListAfter.json.data.volunteers[0].lastPasswordResetAt);

  // C5. Volunteer logs in with temporary password -> mustChangePassword is true
  const volTempLoginRes = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'volunteer.recovery@example.com', password: tempVolPassword, portalRole: 'volunteer' },
  });
  assert.equal(volTempLoginRes.status, 200);
  assert.equal(volTempLoginRes.json.data.user.mustChangePassword, true);

  // C6. Volunteer completes first-login private password change
  const finalVolPassword = 'VolPrivate#2026!';
  const completeFirstLoginRes = await api('/api/auth/volunteer/complete-first-login', {
    method: 'POST',
    token: volTempLoginRes.json.data.accessToken,
    body: {
      newPassword: finalVolPassword,
      confirmPassword: finalVolPassword,
    },
  });
  assert.equal(completeFirstLoginRes.status, 200);
  assert.equal(completeFirstLoginRes.json.data.user.mustChangePassword, false);

  // Temporary password no longer works, final private password works, assigned event/gate intact & scan succeeds
  const staleTempLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'volunteer.recovery@example.com', password: tempVolPassword, portalRole: 'volunteer' },
  });
  assert.equal(staleTempLogin.status, 401);

  const volFinalLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'volunteer.recovery@example.com', password: finalVolPassword, portalRole: 'volunteer' },
  });
  assert.equal(volFinalLogin.status, 200);
  assert.equal(volFinalLogin.json.data.user.mustChangePassword, false);

  const scanRes = await api('/api/checkin/scan', {
    method: 'POST',
    token: volFinalLogin.json.data.accessToken,
    body: {
      qrToken: originalQrToken,
      eventId,
      gateId: northGate._id,
      deviceId: 'recovery-qa-device',
    },
  });
  assert.equal(scanRes.status, 200);
  assert.equal(scanRes.json.data.approved, true);
  assert.equal(scanRes.json.data.result, 'approved');

  const storedTicket = await Ticket.findOne({ ticketId: originalTicketId });
  assert.equal(storedTicket.status, 'checked_in');

  // =========================================================================
  // TEST D & E: OTP SECURITY, RATE LIMITS, COOLDOWN, INVALIDATION & BCRYPT
  // =========================================================================
  const secEmail = 'security.test@example.com';
  const secOrgRes = await api('/api/auth/register-organizer', {
    method: 'POST',
    body: {
      name: 'Security Check Org',
      email: secEmail,
      password: 'InitSecPass#123',
      organizationName: 'SecOps Events',
    },
  });
  assert.equal(secOrgRes.status, 201);

  // D1. Unknown email gets exact anti-enumeration response & zero emails sent
  const countBeforeUnknown = capturedEmails.length;
  const unknownOtpRes = await api('/api/auth/forgot-password/request-otp', {
    method: 'POST',
    body: { email: 'does.not.exist@example.com', portalRole: 'organizer' },
  });
  assert.equal(unknownOtpRes.status, 200);
  assert.equal(
    unknownOtpRes.json.message,
    'If this email is registered, a verification code will be sent to your email.'
  );
  assert.equal(capturedEmails.length, countBeforeUnknown);

  // D2. Issue OTP #1 -> immediately retrying within 60s hits OTP_COOLDOWN (429)
  const secReq1 = await api('/api/auth/forgot-password/request-otp', {
    method: 'POST',
    body: { email: secEmail, portalRole: 'organizer' },
  });
  assert.equal(secReq1.status, 200);
  const otp1 = extractOtpFromEmail(capturedEmails.at(-1).raw);

  const immediateRetry = await api('/api/auth/forgot-password/request-otp', {
    method: 'POST',
    body: { email: secEmail, portalRole: 'organizer' },
  });
  assert.equal(immediateRetry.status, 429);
  assert.equal(immediateRetry.json.code, 'OTP_COOLDOWN');

  // D3. Advance OTP #1 createdAt by 70s and issue OTP #2 -> OTP #1 must now be invalidated!
  await PasswordResetOtp.collection.updateMany(
    { email: secEmail, portalRole: 'organizer' },
    { $set: { createdAt: new Date(Date.now() - 70_000) } }
  );
  const secReq2 = await api('/api/auth/forgot-password/request-otp', {
    method: 'POST',
    body: { email: secEmail, portalRole: 'organizer' },
  });
  assert.equal(secReq2.status, 200);
  const otp2 = extractOtpFromEmail(capturedEmails.at(-1).raw);

  // Try old OTP #1 -> fails
  const oldOtpTry = await api('/api/auth/forgot-password/verify-otp', {
    method: 'POST',
    body: { email: secEmail, otp: otp1 === otp2 ? '000000' : otp1, portalRole: 'organizer' },
  });
  assert.equal(oldOtpTry.status, 400);

  // D4. Total 5 wrong attempts on OTP #2 lock it (oldOtpTry was attempt #1; 3 more return 400; 5th returns 429)
  const wrongOtp = otp2 === '111111' ? '222222' : '111111';
  for (let i = 1; i <= 3; i += 1) {
    const failTry = await api('/api/auth/forgot-password/verify-otp', {
      method: 'POST',
      body: { email: secEmail, otp: wrongOtp, portalRole: 'organizer' },
    });
    assert.equal(failTry.status, 400);
    assert.equal(failTry.json.code, 'OTP_INVALID');
  }
  const fifthTry = await api('/api/auth/forgot-password/verify-otp', {
    method: 'POST',
    body: { email: secEmail, otp: wrongOtp, portalRole: 'organizer' },
  });
  assert.equal(fifthTry.status, 429);
  assert.equal(fifthTry.json.code, 'OTP_MAX_ATTEMPTS');

  // Correct OTP on invalidated/locked record also stays rejected
  const lockedCorrectTry = await api('/api/auth/forgot-password/verify-otp', {
    method: 'POST',
    body: { email: secEmail, otp: otp2, portalRole: 'organizer' },
  });
  assert.equal(lockedCorrectTry.status, 400);

  // D5. Expired OTP returns 400 OTP_EXPIRED
  await PasswordResetOtp.collection.updateMany(
    { email: secEmail, portalRole: 'organizer' },
    { $set: { createdAt: new Date(Date.now() - 140_000) } }
  );
  const secReq3 = await api('/api/auth/forgot-password/request-otp', {
    method: 'POST',
    body: { email: secEmail, portalRole: 'organizer' },
  });
  assert.equal(secReq3.status, 200, JSON.stringify(secReq3.json));
  const otp3 = extractOtpFromEmail(capturedEmails.at(-1).raw);
  await PasswordResetOtp.collection.updateOne(
    { email: secEmail, portalRole: 'organizer', invalidated: false, usedAt: null },
    { $set: { expiresAt: new Date(Date.now() - 10_000) } }
  );
  const expiredTry = await api('/api/auth/forgot-password/verify-otp', {
    method: 'POST',
    body: { email: secEmail, otp: otp3, portalRole: 'organizer' },
  });
  assert.equal(expiredTry.status, 400);
  assert.equal(expiredTry.json.code, 'OTP_EXPIRED');

  // D6. Hourly OTP limit (5/hr) rejects 6th request with 429 OTP_RATE_LIMITED
  for (let n = 4; n <= 5; n += 1) {
    await PasswordResetOtp.collection.updateMany(
      { email: secEmail, portalRole: 'organizer' },
      { $set: { createdAt: new Date(Date.now() - 75_000) } }
    );
    const r = await api('/api/auth/forgot-password/request-otp', {
      method: 'POST',
      body: { email: secEmail, portalRole: 'organizer' },
    });
    assert.equal(r.status, 200);
  }
  await PasswordResetOtp.collection.updateMany(
    { email: secEmail, portalRole: 'organizer' },
    { $set: { createdAt: new Date(Date.now() - 75_000) } }
  );
  const sixthInHour = await api('/api/auth/forgot-password/request-otp', {
    method: 'POST',
    body: { email: secEmail, portalRole: 'organizer' },
  });
  assert.equal(sixthInHour.status, 429);
  assert.equal(sixthInHour.json.code, 'OTP_RATE_LIMITED');

  // TEST E: Verify updated organizer password uses bcrypt hash in MongoDB
  const orgUserDb = await User.findOne({ email: 'org.recovery@example.com' }).select('+passwordHash');
  assert.ok(orgUserDb.passwordHash.startsWith('$2'));
  assert.equal(await orgUserDb.comparePassword(newOrgPassword), true);
});
