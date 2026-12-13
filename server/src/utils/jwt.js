import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

/**
 * Signs a short-lived JWT access token containing user identity and role.
 */
export function signAccessToken(user) {
  return jwt.sign(
    {
      sub: String(user._id),
      role: user.role,
    },
    env.JWT_ACCESS_SECRET,
    { expiresIn: env.JWT_ACCESS_EXPIRES_IN }
  );
}

/**
 * Signs a longer-lived refresh token stored in an HTTP-only cookie.
 */
export function signRefreshToken(user) {
  return jwt.sign(
    {
      sub: String(user._id),
      type: 'refresh',
      jti: crypto.randomUUID(),
    },
    env.JWT_REFRESH_SECRET,
    { expiresIn: env.JWT_REFRESH_EXPIRES_IN }
  );
}

export function verifyAccessToken(token) {
  return jwt.verify(token, env.JWT_ACCESS_SECRET);
}

export function verifyRefreshToken(token) {
  return jwt.verify(token, env.JWT_REFRESH_SECRET);
}

/**
 * Stores only a SHA-256 hash of the refresh token in MongoDB so a database leak
 * cannot be used to mint new sessions.
 */
export function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}
