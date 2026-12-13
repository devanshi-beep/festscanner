import { User } from '../models/User.js';
import { AppError } from '../utils/AppError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { verifyAccessToken } from '../utils/jwt.js';

/**
 * Verifies Bearer JWT access token and attaches the active User to req.user.
 */
export const requireAuth = asyncHandler(async (req, _res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new AppError('Authentication required', 401, 'UNAUTHORIZED');
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    throw new AppError('Authentication token missing', 401, 'UNAUTHORIZED');
  }

  let payload;
  try {
    payload = verifyAccessToken(token);
  } catch (err) {
    const code = err.name === 'TokenExpiredError' ? 'TOKEN_EXPIRED' : 'INVALID_TOKEN';
    throw new AppError('Invalid or expired authentication token', 401, code);
  }

  const user = await User.findById(payload.sub);
  if (!user || !user.isActive || user.accountStatus !== 'active') {
    throw new AppError('Account not found or deactivated', 401, 'ACCOUNT_INACTIVE');
  }

  req.user = user;
  next();
});

/**
 * Attaches req.user when a valid Bearer token is present, otherwise proceeds anonymously.
 */
export const optionalAuth = asyncHandler(async (req, _res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return next();
  }
  const token = authHeader.slice(7).trim();
  if (!token) return next();

  try {
    const payload = verifyAccessToken(token);
    const user = await User.findById(payload.sub);
    if (user && user.isActive && user.accountStatus === 'active') {
      req.user = user;
    }
  } catch {
    // Proceed as unauthenticated for optional public routes
  }
  return next();
});
