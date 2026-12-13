import nodemailer from 'nodemailer';
import { env } from '../config/env.js';
import { AppError } from '../utils/AppError.js';

function getSmtpSettings() {
  const host = (process.env.SMTP_HOST ?? env.SMTP_HOST ?? '').trim();
  const port = Number(process.env.SMTP_PORT ?? env.SMTP_PORT ?? 587);
  const secure = String(process.env.SMTP_SECURE ?? env.SMTP_SECURE ?? 'false') === 'true';
  const user = (process.env.SMTP_USER ?? env.SMTP_USER ?? '').trim();
  const pass = process.env.SMTP_PASS ?? env.SMTP_PASS ?? '';
  const from = (process.env.SMTP_FROM ?? env.SMTP_FROM ?? 'FEST CHECK-IN <noreply@festcheckin.app>').trim();

  return { host, port, secure, user, pass, from };
}

function createTransporter(requireConfigured = false) {
  const smtp = getSmtpSettings();
  if (!smtp.host) {
    if (requireConfigured) {
      throw new AppError(
        'Email delivery service is not configured. Configure SMTP_HOST, SMTP_USER, and SMTP_PASS in server/.env.',
        503,
        'EMAIL_DELIVERY_FAILED'
      );
    }
    return { transporter: nodemailer.createTransport({ jsonTransport: true }), smtp };
  }

  const transporter = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    auth: smtp.user ? { user: smtp.user, pass: smtp.pass } : undefined,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 12000,
  });

  return { transporter, smtp };
}

export function isSmtpConfigured() {
  return Boolean(getSmtpSettings().host);
}

/**
 * Sends a registration & ticket confirmation email strictly after DB persistence succeeds.
 */
export async function sendRegistrationConfirmationEmail({ registration, ticket, event }) {
  const clientOrigin = (process.env.CLIENT_ORIGIN || env.CLIENT_ORIGIN).split(',')[0].trim();
  const ticketUrl = `${clientOrigin}/ticket?ticket=${encodeURIComponent(ticket.ticketId)}`;
  const startLabel = new Date(event.startTime).toLocaleString();
  const instructions =
    event.ticketConfig?.entryInstructions ||
    'Present this QR ticket at your assigned gate along with valid photo ID.';

  const subject = `Ticket Confirmed: ${event.name} (${ticket.ticketId})`;
  const text = [
    `Hello ${registration.attendee.name},`,
    '',
    `Your registration for ${event.name} is confirmed.`,
    `Registration ID: ${registration.registrationId}`,
    `Ticket ID: ${ticket.ticketId}`,
    `Date & Time: ${startLabel}`,
    `Venue: ${event.venue}`,
    '',
    `Access your digital ticket: ${ticketUrl}`,
    `Entry Instructions: ${instructions}`,
  ].join('\n');

  const html = `
    <div style="font-family: sans-serif; max-width: 560px; margin: 0 auto; color: #14151A;">
      <div style="background: ${event.ticketBranding?.accentColor || '#FF7043'}; padding: 20px 24px; border-radius: 16px 16px 0 0;">
        <p style="margin: 0; font-size: 12px; font-weight: bold;">FEST CHECK-IN • ENTRY PASS CONFIRMED</p>
        <h1 style="margin: 6px 0 0; font-size: 22px;">${event.name}</h1>
      </div>
      <div style="background: #FFFDF7; padding: 24px; border: 1px solid #E5E3DC; border-radius: 0 0 16px 16px;">
        <p>Hi <strong>${registration.attendee.name}</strong>,</p>
        <p>Your registration has been saved and your QR ticket is ready.</p>
        <table style="width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 14px;">
          <tr><td style="padding: 6px 0; color: #6A6B75;">Registration ID</td><td style="font-weight: bold;">${registration.registrationId}</td></tr>
          <tr><td style="padding: 6px 0; color: #6A6B75;">Ticket Code</td><td style="font-weight: bold;">${ticket.ticketId}</td></tr>
          <tr><td style="padding: 6px 0; color: #6A6B75;">Date &amp; Time</td><td>${startLabel}</td></tr>
          <tr><td style="padding: 6px 0; color: #6A6B75;">Venue</td><td>${event.venue}</td></tr>
        </table>
        <p><a href="${ticketUrl}" style="display: inline-block; background: #14151A; color: #FFFFFF; padding: 12px 20px; border-radius: 999px; text-decoration: none; font-weight: bold;">Open Digital Ticket</a></p>
        <p style="font-size: 12px; color: #6A6B75; margin-top: 16px;">${instructions}</p>
      </div>
    </div>
  `;

  try {
    const { transporter, smtp } = createTransporter(false);
    const info = await transporter.sendMail({
      from: smtp.from,
      to: registration.attendee.email,
      subject,
      text,
      html,
    });

    return {
      delivered: Boolean(smtp.host),
      mode: smtp.host ? 'smtp' : 'preview',
      messageId: info.messageId,
      ticketUrl,
      recipient: registration.attendee.email,
    };
  } catch (err) {
    console.error('[email] Failed to dispatch confirmation email:', err.message);
    return {
      delivered: false,
      mode: isSmtpConfigured() ? 'smtp_error' : 'preview',
      error: err.message,
      ticketUrl,
      recipient: registration.attendee.email,
    };
  }
}

/**
 * Dispatches a 6-digit password reset verification code over real SMTP.
 * Never logs the OTP value and throws if SMTP is unconfigured or delivery fails.
 */
export async function sendPasswordResetOtpEmail({ to, otp }) {
  const { transporter, smtp } = createTransporter(true);

  const subject = 'FEST CHECK-IN — Password Reset Verification Code';
  const text = [
    'Hello,',
    '',
    'We received a request to reset your FEST CHECK-IN account password.',
    '',
    `Your verification code is: ${otp}`,
    '',
    'This code expires in 5 minutes.',
    '',
    'If you did not request this change, you can ignore this email.',
    '',
    'Thank you,',
    'FEST CHECK-IN',
  ].join('\n');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 520px; margin: 0 auto; background: #101114; color: #F4F0E9; border-radius: 20px; overflow: hidden; border: 1px solid #2A2D34;">
      <div style="padding: 24px 28px; background: #202328; border-bottom: 1px solid #2A2D34;">
        <p style="margin: 0; font-size: 11px; font-weight: 700; letter-spacing: 0.08em; color: #42BDB0; text-transform: uppercase;">FEST CHECK-IN • Security</p>
        <h1 style="margin: 8px 0 0; font-size: 20px; color: #F4F0E9;">Password Reset Verification Code</h1>
      </div>
      <div style="padding: 28px;">
        <p style="margin: 0 0 14px; font-size: 14px; color: #F4F0E9;">Hello,</p>
        <p style="margin: 0 0 20px; font-size: 14px; color: #A7A9AE; line-height: 1.55;">
          We received a request to reset your FEST CHECK-IN account password. Enter the verification code below:
        </p>
        <div style="background: #25282D; border: 1px solid #FF7043; border-radius: 14px; padding: 18px; text-align: center; margin: 0 0 20px;">
          <span style="font-family: monospace; font-size: 32px; font-weight: 800; letter-spacing: 0.22em; color: #FF7043;">${otp}</span>
        </div>
        <p style="margin: 0 0 10px; font-size: 13px; color: #42BDB0; font-weight: 600;">This code expires in 5 minutes.</p>
        <p style="margin: 0; font-size: 12px; color: #A7A9AE; line-height: 1.5;">
          If you did not request this change, you can ignore this email.<br/><br/>Thank you,<br/>FEST CHECK-IN
        </p>
      </div>
    </div>
  `;

  try {
    const info = await transporter.sendMail({
      from: smtp.from,
      to,
      subject,
      text,
      html,
    });
    return {
      delivered: true,
      messageId: info.messageId,
    };
  } catch (err) {
    console.error('[email] Failed to send OTP verification email:', err.message);
    throw new AppError(
      'Unable to send verification code email right now. Check SMTP configuration and try again.',
      503,
      'EMAIL_DELIVERY_FAILED'
    );
  }
}

export async function sendPasswordChangedConfirmationEmail({ to, name }) {
  if (!isSmtpConfigured()) return { delivered: false, mode: 'skipped' };

  const { transporter, smtp } = createTransporter(false);
  const subject = 'FEST CHECK-IN — Password Successfully Updated';
  const text = [
    `Hello ${name || 'User'},`,
    '',
    'Your FEST CHECK-IN account password was successfully updated.',
    'If you did not perform this change, contact your event organizer or administrator immediately.',
    '',
    'Thank you,',
    'FEST CHECK-IN',
  ].join('\n');

  try {
    const info = await transporter.sendMail({
      from: smtp.from,
      to,
      subject,
      text,
    });
    return { delivered: true, messageId: info.messageId };
  } catch (err) {
    console.error('[email] Failed to send password change confirmation:', err.message);
    return { delivered: false, error: err.message };
  }
}

export async function sendVolunteerResetRequestNotificationEmail({
  to,
  organizerName,
  volunteerName,
  volunteerEmail,
  eventName,
}) {
  if (!isSmtpConfigured()) return { delivered: false, mode: 'skipped' };

  const { transporter, smtp } = createTransporter(false);
  const clientOrigin = (process.env.CLIENT_ORIGIN || env.CLIENT_ORIGIN).split(',')[0].trim();
  const manageUrl = `${clientOrigin}/admin/volunteers`;

  const subject = `FEST CHECK-IN — Volunteer Password Reset Requested (${volunteerName})`;
  const text = [
    `Hello ${organizerName || 'Organizer'},`,
    '',
    `Volunteer ${volunteerName} (${volunteerEmail}) has requested a password reset for your event "${eventName}".`,
    '',
    `Open Volunteer Management to generate a new temporary password: ${manageUrl}`,
    '',
    'Thank you,',
    'FEST CHECK-IN',
  ].join('\n');

  try {
    const info = await transporter.sendMail({
      from: smtp.from,
      to,
      subject,
      text,
    });
    return { delivered: true, messageId: info.messageId };
  } catch (err) {
    console.error('[email] Failed to notify organizer of volunteer reset request:', err.message);
    return { delivered: false, error: err.message };
  }
}
