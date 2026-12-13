import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { Organization } from '../models/Organization.js';
import { PasswordResetOtp } from '../models/PasswordResetOtp.js';
import { User } from '../models/User.js';
import { VolunteerAssignment } from '../models/VolunteerAssignment.js';
import { VolunteerResetRequest } from '../models/VolunteerResetRequest.js';
import {
  isSmtpConfigured,
  sendPasswordChangedConfirmationEmail,
  sendPasswordResetOtpEmail,
  sendVolunteerResetRequestNotificationEmail,
} from '../services/emailService.js';
import { emitToEvent } from '../services/socketService.js';
import { AppError } from '../utils/AppError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { hashToken } from '../utils/jwt.js';
import { getRefreshCookieClearOptions, issueSessionTokens } from './authController.js';

const OTP_TTL_MS = 5 * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000;
const MAX_OTP_PER_HOUR = 5;
const RESET_AUTH_TTL_MS = 10 * 60 * 1000;
const REFRESH_COOKIE_NAME = 'fest_refresh_token';

function hashOtp(userId, otp) {
  return crypto
    .createHmac('sha256', env.JWT_ACCESS_SECRET)
    .update(`${String(userId)}:${String(otp)}`)
    .digest('hex');
}

function constantTimeHexEqual(hexA, hexB) {
  if (!hexA || !hexB || hexA.length !== hexB.length) return false;
  return crypto.timingSafeEqual(Buffer.from(hexA, 'hex'), Buffer.from(hexB, 'hex'));
}

function userMatchesRecoveryPortal(userRole, portalRole) {
  if (userRole === 'volunteer') return false;
  if (portalRole === 'organizer') return ['organizer', 'admin'].includes(userRole);
  return ['attendee', 'student'].includes(userRole);
}

/**
 * Step 1/2: Generates a single-use 6-digit hashed OTP, invalidates prior OTPs,
 * enforces 60s resend cooldown & hourly cap, and sends real SMTP email.
 */
export const requestPasswordResetOtp = asyncHandler(async (req, res) => {
  const { email, portalRole } = req.body;

  if (!isSmtpConfigured()) {
    throw new AppError(
      'Email verification service is not configured. Configure SMTP credentials in server/.env to send OTP codes.',
      503,
      'EMAIL_DELIVERY_FAILED'
    );
  }

  const now = new Date();
  const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000);

  // Enforce cooldown & hourly cap even across active requests for this email+portal
  const [latestOtp, hourlyCount] = await Promise.all([
    PasswordResetOtp.findOne({ email, portalRole }).sort({ createdAt: -1 }),
    PasswordResetOtp.countDocuments({ email, portalRole, createdAt: { $gte: oneHourAgo } }),
  ]);

  if (latestOtp && now.getTime() - latestOtp.createdAt.getTime() < RESEND_COOLDOWN_MS) {
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((RESEND_COOLDOWN_MS - (now.getTime() - latestOtp.createdAt.getTime())) / 1000)
    );
    throw new AppError(
      `Please wait ${retryAfterSeconds} seconds before requesting another verification code.`,
      429,
      'OTP_COOLDOWN',
      { retryAfterSeconds }
    );
  }

  if (hourlyCount >= MAX_OTP_PER_HOUR) {
    throw new AppError(
      'Maximum hourly verification code limit reached. Please try again later.',
      429,
      'OTP_RATE_LIMITED'
    );
  }

  const user = await User.findOne({ email });
  const eligible =
    Boolean(user) &&
    user.isActive &&
    user.accountStatus === 'active' &&
    userMatchesRecoveryPortal(user.role, portalRole);

  if (!eligible) {
    // Anti-enumeration: identical response for unregistered or ineligible emails
    return res.json({
      success: true,
      message: 'If this email is registered, a verification code will be sent to your email.',
      data: { expiresInSeconds: 300, cooldownSeconds: 60 },
    });
  }

  // Invalidate any previously issued unused OTPs for this account
  await PasswordResetOtp.updateMany(
    { userId: user._id, usedAt: null, invalidated: false },
    { $set: { invalidated: true } }
  );

  const otp = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  const otpHash = hashOtp(user._id, otp);

  const otpDoc = await PasswordResetOtp.create({
    userId: user._id,
    email: user.email,
    portalRole,
    otpHash,
    expiresAt: new Date(now.getTime() + OTP_TTL_MS),
  });

  try {
    await sendPasswordResetOtpEmail({ to: user.email, otp });
  } catch (err) {
    // Never leave a dangling usable OTP or claim success if SMTP dispatch failed
    await PasswordResetOtp.deleteOne({ _id: otpDoc._id });
    throw err;
  }

  return res.json({
    success: true,
    message: 'If this email is registered, a verification code will be sent to your email.',
    data: { expiresInSeconds: 300, cooldownSeconds: 60 },
  });
});

/**
 * Step 3: Verifies 6-digit OTP atomically (single-use, max 5 attempts)
 * and returns a short-lived reset authorization token.
 */
export const verifyPasswordResetOtp = asyncHandler(async (req, res) => {
  const { email, otp, portalRole } = req.body;
  const now = new Date();

  const otpDoc = await PasswordResetOtp.findOne({
    email,
    portalRole,
    usedAt: null,
    invalidated: false,
  })
    .select('+otpHash')
    .sort({ createdAt: -1 });

  if (!otpDoc) {
    throw new AppError(
      'Verification code is invalid or has expired. Request a new code.',
      400,
      'OTP_INVALID_OR_EXPIRED'
    );
  }

  if (otpDoc.expiresAt.getTime() < now.getTime()) {
    await PasswordResetOtp.updateOne({ _id: otpDoc._id }, { $set: { invalidated: true } });
    throw new AppError(
      'Verification code has expired. Request a new code.',
      400,
      'OTP_EXPIRED'
    );
  }

  if (otpDoc.attempts >= otpDoc.maxAttempts) {
    await PasswordResetOtp.updateOne({ _id: otpDoc._id }, { $set: { invalidated: true } });
    throw new AppError(
      'Maximum verification attempts exceeded. Request a new verification code.',
      429,
      'OTP_MAX_ATTEMPTS'
    );
  }

  const candidateHash = hashOtp(otpDoc.userId, otp);
  const matches = constantTimeHexEqual(candidateHash, otpDoc.otpHash);

  if (!matches) {
    const updated = await PasswordResetOtp.findOneAndUpdate(
      { _id: otpDoc._id, usedAt: null, invalidated: false },
      { $inc: { attempts: 1 } },
      { new: true }
    );
    const attemptsUsed = updated?.attempts || otpDoc.attempts + 1;
    const remaining = Math.max(0, otpDoc.maxAttempts - attemptsUsed);

    if (remaining === 0) {
      await PasswordResetOtp.updateOne({ _id: otpDoc._id }, { $set: { invalidated: true } });
      throw new AppError(
        'Too many incorrect verification attempts. Request a new verification code.',
        429,
        'OTP_MAX_ATTEMPTS'
      );
    }

    throw new AppError(
      `Invalid verification code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`,
      400,
      'OTP_INVALID',
      { attemptsRemaining: remaining }
    );
  }

  const rawResetToken = crypto.randomBytes(32).toString('hex');
  const resetAuthHash = hashToken(rawResetToken);
  const resetExpiresAt = new Date(now.getTime() + RESET_AUTH_TTL_MS);

  const claimed = await PasswordResetOtp.findOneAndUpdate(
    {
      _id: otpDoc._id,
      usedAt: null,
      invalidated: false,
      expiresAt: { $gt: now },
    },
    {
      $set: {
        usedAt: now,
        resetAuthorizationHash: resetAuthHash,
        resetAuthorizationExpiresAt: resetExpiresAt,
      },
    },
    { new: true }
  );

  if (!claimed) {
    throw new AppError('Verification code has already been used or expired.', 400, 'OTP_ALREADY_USED');
  }

  res.json({
    success: true,
    message: 'Verification code confirmed. You may now set a new password.',
    data: {
      resetToken: rawResetToken,
      expiresInSeconds: Math.floor(RESET_AUTH_TTL_MS / 1000),
    },
  });
});

/**
 * Step 4: Completes password reset using the short-lived reset authorization token,
 * hashes password with bcrypt, revokes existing sessions, and preserves role/events/tickets.
 */
export const completeOtpPasswordReset = asyncHandler(async (req, res) => {
  const { resetToken, newPassword } = req.body;
  const now = new Date();
  const resetAuthHash = hashToken(resetToken);

  const otpRecord = await PasswordResetOtp.findOneAndUpdate(
    {
      resetAuthorizationHash: resetAuthHash,
      usedAt: { $ne: null },
      resetCompletedAt: null,
      resetAuthorizationExpiresAt: { $gt: now },
    },
    {
      $set: {
        resetCompletedAt: now,
        invalidated: true,
      },
    },
    { new: true }
  );

  if (!otpRecord) {
    throw new AppError(
      'Password reset session is invalid or has expired. Verify a new code.',
      400,
      'RESET_TOKEN_INVALID'
    );
  }

  const user = await User.findById(otpRecord.userId).select('+passwordHash +refreshTokenHash');
  if (!user || !user.isActive || user.role === 'volunteer') {
    throw new AppError('Account cannot be updated via OTP recovery.', 403, 'ACCOUNT_NOT_ELIGIBLE');
  }

  user.passwordHash = await User.hashPassword(newPassword);
  user.refreshTokenHash = null;
  user.passwordResetTokenHash = null;
  user.passwordResetExpiresAt = null;
  user.mustChangePassword = false;
  user.lastPasswordResetAt = now;
  await user.save();

  await PasswordResetOtp.updateMany(
    { userId: user._id, _id: { $ne: otpRecord._id }, invalidated: false },
    { $set: { invalidated: true } }
  );

  res.clearCookie(REFRESH_COOKIE_NAME, getRefreshCookieClearOptions(req));
  await sendPasswordChangedConfirmationEmail({ to: user.email, name: user.name });

  res.json({
    success: true,
    message: 'Your password has been successfully updated. You can now log in using your new password.',
  });
});

/**
 * Volunteer recovery policy: Volunteers request a password reset handled by their organizer.
 * Prevents spam and email enumeration.
 */
export const requestVolunteerPasswordReset = asyncHandler(async (req, res) => {
  const { email } = req.body;
  const volunteer = await User.findOne({ email, role: 'volunteer', isActive: true });

  if (volunteer) {
    const assignments = await VolunteerAssignment.find({
      volunteerId: volunteer._id,
      isActive: true,
    })
      .populate('eventId', 'name organizationId')
      .populate({
        path: 'organizationId',
        select: 'name ownerId',
        populate: { path: 'ownerId', select: 'name email' },
      });

    for (const assn of assignments) {
      if (!assn.eventId?._id) continue;

      const existingPending = await VolunteerResetRequest.findOne({
        volunteerId: volunteer._id,
        eventId: assn.eventId._id,
        status: 'pending',
      });

      if (!existingPending) {
        await VolunteerResetRequest.create({
          volunteerId: volunteer._id,
          eventId: assn.eventId._id,
          organizationId: assn.organizationId?._id || assn.eventId.organizationId,
          assignmentId: assn._id,
          requestedEmail: volunteer.email,
          status: 'pending',
          requestedAt: new Date(),
        });

        emitToEvent(assn.eventId._id, 'volunteer:activity', {
          volunteerId: volunteer._id,
          resetRequested: true,
        });

        const ownerEmail = assn.organizationId?.ownerId?.email;
        if (ownerEmail) {
          await sendVolunteerResetRequestNotificationEmail({
            to: ownerEmail,
            organizerName: assn.organizationId?.ownerId?.name,
            volunteerName: volunteer.name,
            volunteerEmail: volunteer.email,
            eventName: assn.eventId.name,
          });
        }
      }
    }
  }

  res.json({
    success: true,
    message:
      'Your password reset request has been sent to your event organizer. You will receive your new login credentials once the organizer approves the request.',
  });
});

/**
 * Volunteer first-login password change after signing in with an organizer-reset temporary password.
 */
export const completeVolunteerFirstLoginPassword = asyncHandler(async (req, res) => {
  const { newPassword } = req.body;

  const user = await User.findById(req.user._id).select('+passwordHash +refreshTokenHash');
  if (!user || user.role !== 'volunteer' || !user.isActive) {
    throw new AppError('Volunteer account not found or inactive.', 403, 'ACCOUNT_INACTIVE');
  }

  user.passwordHash = await User.hashPassword(newPassword);
  user.mustChangePassword = false;
  user.lastPasswordResetAt = new Date();
  const session = await issueSessionTokens(user, res);

  res.json({
    success: true,
    message: 'Password updated successfully.',
    data: session,
  });
});
