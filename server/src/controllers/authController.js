import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { Organization } from '../models/Organization.js';
import { User } from '../models/User.js';
import { VolunteerAssignment } from '../models/VolunteerAssignment.js';
import { AppError } from '../utils/AppError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  hashToken,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from '../utils/jwt.js';
import { runWithTransaction } from '../utils/transaction.js';

const REFRESH_COOKIE_NAME = 'fest_refresh_token';

export function getRefreshCookieClearOptions(req = null) {
  const forwardedProto = req?.get?.('x-forwarded-proto') || req?.headers?.['x-forwarded-proto'];
  const isCrossSiteHttps =
    env.NODE_ENV === 'production' || Boolean(req && (req.secure || forwardedProto === 'https'));
  return {
    httpOnly: true,
    secure: isCrossSiteHttps,
    sameSite: isCrossSiteHttps ? 'none' : 'strict',
    path: '/api/auth',
  };
}

export function getRefreshCookieOptions(req = null) {
  return {
    ...getRefreshCookieClearOptions(req),
    maxAge: 7 * 24 * 60 * 60 * 1000,
  };
}

export async function issueSessionTokens(user, res, session = null, req = null) {
  const accessToken = signAccessToken(user);
  const refreshToken = signRefreshToken(user);

  user.refreshTokenHash = hashToken(refreshToken);
  await user.save(session ? { session } : undefined);

  res.cookie(REFRESH_COOKIE_NAME, refreshToken, getRefreshCookieOptions(req || res?.req));

  return {
    accessToken,
    user: user.toJSON(),
  };
}

function makeSlug(name) {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  return `${base || 'org'}-${crypto.randomBytes(3).toString('hex')}`;
}

export const register = asyncHandler(async (req, res) => {
  const { name, email, password, studentId, department, year, phone } = req.body;

  const existingEmail = await User.findOne({ email });
  if (existingEmail) {
    throw new AppError('An account with this email already exists', 409, 'EMAIL_EXISTS');
  }

  const passwordHash = await User.hashPassword(password);

  // Public registration forces role to 'attendee'
  const user = await User.create({
    name,
    email,
    passwordHash,
    role: 'attendee',
    studentId: studentId ? studentId.toUpperCase() : undefined,
    department,
    year,
    phone,
  });

  const session = await issueSessionTokens(user, res);
  res.status(201).json({
    success: true,
    data: session,
  });
});

export const registerOrganizer = asyncHandler(async (req, res) => {
  const { name, email, password, organizationName, organizationDescription } = req.body;

  const existingEmail = await User.findOne({ email });
  if (existingEmail) {
    throw new AppError('An account with this email already exists', 409, 'EMAIL_EXISTS');
  }

  const passwordHash = await User.hashPassword(password);

  const result = await runWithTransaction(async (session) => {
    const [user] = await User.create(
      [
        {
          name,
          email,
          passwordHash,
          role: 'organizer',
        },
      ],
      session ? { session } : undefined
    );

    const [organization] = await Organization.create(
      [
        {
          name: organizationName,
          slug: makeSlug(organizationName),
          description: organizationDescription || '',
          ownerId: user._id,
          members: [{ userId: user._id, role: 'owner' }],
        },
      ],
      session ? { session } : undefined
    );

    const tokens = await issueSessionTokens(user, res, session);
    return { ...tokens, organization };
  });

  res.status(201).json({
    success: true,
    data: result,
  });
});

function roleMatchesPortal(userRole, portalRole) {
  if (!portalRole) return true;
  if (['attendee', 'student'].includes(portalRole)) {
    return ['attendee', 'student'].includes(userRole);
  }
  if (portalRole === 'volunteer') {
    return userRole === 'volunteer';
  }
  if (['organizer', 'admin'].includes(portalRole)) {
    return ['organizer', 'admin'].includes(userRole);
  }
  return false;
}

export const login = asyncHandler(async (req, res) => {
  const { email, password, portalRole } = req.body;

  const user = await User.findOne({ email }).select('+passwordHash +refreshTokenHash');
  if (!user) {
    throw new AppError('Invalid email or password', 401, 'INVALID_CREDENTIALS');
  }

  if (!user.isActive || user.accountStatus !== 'active') {
    throw new AppError('This account has been deactivated by an administrator', 403, 'ACCOUNT_INACTIVE');
  }

  const isMatch = await user.comparePassword(password);
  if (!isMatch) {
    throw new AppError('Invalid email or password', 401, 'INVALID_CREDENTIALS');
  }

  if (!roleMatchesPortal(user.role, portalRole)) {
    throw new AppError(
      `This account cannot sign in via the ${portalRole} portal`,
      403,
      'PORTAL_ROLE_MISMATCH'
    );
  }

  const session = await issueSessionTokens(user, res);
  res.json({
    success: true,
    data: session,
  });
});

export const refresh = asyncHandler(async (req, res) => {
  const token = req.cookies?.[REFRESH_COOKIE_NAME];
  if (!token) {
    throw new AppError('Refresh token missing', 401, 'REFRESH_MISSING');
  }

  let payload;
  try {
    payload = verifyRefreshToken(token);
  } catch {
    res.clearCookie(REFRESH_COOKIE_NAME, getRefreshCookieClearOptions(req));
    throw new AppError('Invalid or expired refresh token', 401, 'REFRESH_INVALID');
  }

  const user = await User.findById(payload.sub).select('+refreshTokenHash');
  if (!user || !user.isActive || user.accountStatus !== 'active' || !user.refreshTokenHash) {
    res.clearCookie(REFRESH_COOKIE_NAME, getRefreshCookieClearOptions(req));
    throw new AppError('Session is no longer valid', 401, 'SESSION_REVOKED');
  }

  if (user.refreshTokenHash !== hashToken(token)) {
    user.refreshTokenHash = null;
    await user.save();
    res.clearCookie(REFRESH_COOKIE_NAME, getRefreshCookieClearOptions(req));
    throw new AppError('Refresh token mismatch; session revoked', 401, 'REFRESH_REUSE_DETECTED');
  }

  const session = await issueSessionTokens(user, res, null, req);
  res.json({
    success: true,
    data: session,
  });
});

export const logout = asyncHandler(async (req, res) => {
  const token = req.cookies?.[REFRESH_COOKIE_NAME];
  if (token) {
    try {
      const payload = verifyRefreshToken(token);
      await User.findByIdAndUpdate(payload.sub, { $set: { refreshTokenHash: null } });
    } catch {
      // Ignore invalid cookie on logout
    }
  }

  res.clearCookie(REFRESH_COOKIE_NAME, getRefreshCookieClearOptions(req));
  res.json({
    success: true,
    message: 'Logged out successfully',
  });
});

export const forgotPassword = asyncHandler(async (req, res) => {
  const { email } = req.body;
  const user = await User.findOne({ email }).select('+passwordResetTokenHash +passwordResetExpiresAt');

  let devResetToken;
  if (user && user.isActive) {
    const rawToken = crypto.randomBytes(24).toString('hex');
    user.passwordResetTokenHash = hashToken(rawToken);
    user.passwordResetExpiresAt = new Date(Date.now() + 15 * 60 * 1000);
    await user.save();

    if (env.NODE_ENV !== 'production') {
      devResetToken = rawToken;
    }
  }

  res.json({
    success: true,
    message: 'If an account matches that email, password reset instructions have been prepared.',
    ...(devResetToken ? { data: { devResetToken } } : {}),
  });
});

export const resetPassword = asyncHandler(async (req, res) => {
  const { token, newPassword } = req.body;
  const tokenHash = hashToken(token);

  const user = await User.findOne({
    passwordResetTokenHash: tokenHash,
    passwordResetExpiresAt: { $gt: new Date() },
  }).select('+passwordResetTokenHash +passwordResetExpiresAt +refreshTokenHash');

  if (!user) {
    throw new AppError('Invalid or expired password reset token', 400, 'RESET_TOKEN_INVALID');
  }

  user.passwordHash = await User.hashPassword(newPassword);
  user.passwordResetTokenHash = null;
  user.passwordResetExpiresAt = null;
  user.refreshTokenHash = null;
  await user.save();

  res.clearCookie(REFRESH_COOKIE_NAME, getRefreshCookieClearOptions(req));
  res.json({
    success: true,
    message: 'Password updated successfully. Please sign in with your new password.',
  });
});

export const getMe = asyncHandler(async (req, res) => {
  const extras = {};

  if (['organizer', 'admin'].includes(req.user.role)) {
    extras.organizations = await Organization.find({
      isActive: true,
      $or: [{ ownerId: req.user._id }, { 'members.userId': req.user._id }],
    }).select('name slug description settings ownerId');
  } else if (req.user.role === 'volunteer') {
    extras.assignments = await VolunteerAssignment.find({
      volunteerId: req.user._id,
      isActive: true,
    })
      .populate('eventId', 'name venue startTime endTime category status')
      .populate('assignedGates', 'name location status');
  }

  res.json({
    success: true,
    data: {
      user: req.user.toJSON(),
      ...extras,
    },
  });
});

export const updateMe = asyncHandler(async (req, res) => {
  const allowedFields = ['name', 'studentId', 'department', 'year', 'phone'];
  for (const field of allowedFields) {
    if (req.body[field] !== undefined) {
      req.user[field] =
        field === 'studentId' && req.body[field]
          ? req.body[field].toUpperCase()
          : req.body[field];
    }
  }

  await req.user.save();
  res.json({
    success: true,
    data: { user: req.user.toJSON() },
  });
});
