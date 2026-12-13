import { Router } from 'express';
import {
  forgotPassword,
  getMe,
  login,
  logout,
  refresh,
  register,
  registerOrganizer,
  resetPassword,
  updateMe,
} from '../controllers/authController.js';
import { requireAuth } from '../middleware/auth.js';
import { authLimiter, otpRequestLimiter, otpVerifyLimiter } from '../middleware/rateLimiter.js';
import { requireRole } from '../middleware/rbac.js';
import { validate } from '../middleware/validate.js';
import {
  completeFirstLoginSchema,
  completeOtpResetSchema,
  forgotPasswordSchema,
  loginSchema,
  registerOrganizerSchema,
  registerSchema,
  requestOtpSchema,
  resetPasswordSchema,
  updateProfileSchema,
  verifyOtpSchema,
  volunteerResetRequestSchema,
} from '../validators/authValidators.js';
import {
  completeOtpPasswordReset,
  completeVolunteerFirstLoginPassword,
  requestPasswordResetOtp,
  requestVolunteerPasswordReset,
  verifyPasswordResetOtp,
} from '../controllers/passwordRecoveryController.js';

const router = Router();

router.post('/register', authLimiter, validate(registerSchema), register);
router.post('/register-organizer', authLimiter, validate(registerOrganizerSchema), registerOrganizer);
router.post('/login', authLimiter, validate(loginSchema), login);
router.post('/refresh', refresh);
router.post('/logout', logout);
router.post('/forgot-password', authLimiter, validate(forgotPasswordSchema), forgotPassword);
router.post('/reset-password', authLimiter, validate(resetPasswordSchema), resetPassword);
router.post('/forgot-password/request-otp', otpRequestLimiter, validate(requestOtpSchema), requestPasswordResetOtp);
router.post('/forgot-password/verify-otp', otpVerifyLimiter, validate(verifyOtpSchema), verifyPasswordResetOtp);
router.post('/forgot-password/reset-password', authLimiter, validate(completeOtpResetSchema), completeOtpPasswordReset);
router.post('/volunteer/request-reset', otpRequestLimiter, validate(volunteerResetRequestSchema), requestVolunteerPasswordReset);
router.post(
  '/volunteer/complete-first-login',
  requireAuth,
  requireRole('volunteer'),
  validate(completeFirstLoginSchema),
  completeVolunteerFirstLoginPassword
);
router.get('/me', requireAuth, getMe);
router.patch('/me', requireAuth, validate(updateProfileSchema), updateMe);

export default router;
