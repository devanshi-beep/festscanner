import rateLimit from 'express-rate-limit';
import { env } from '../config/env.js';

const dynamicMax = (testLimit, defaultLimit) => () =>
  process.env.NODE_ENV === 'test' || env.NODE_ENV === 'test' ? testLimit : defaultLimit;

export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: dynamicMax(1000, 30),
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    code: 'RATE_LIMITED',
    message: 'Too many authentication attempts. Please try again in 15 minutes.',
  },
});

export const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: dynamicMax(2000, 180),
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    code: 'RATE_LIMITED',
    message: 'Too many requests. Please slow down.',
  },
});

export const otpRequestLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: dynamicMax(200, 10),
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    code: 'OTP_RATE_LIMITED',
    message: 'Too many verification code requests. Please wait 15 minutes and try again.',
  },
});

export const otpVerifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: dynamicMax(200, 15),
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    code: 'OTP_RATE_LIMITED',
    message: 'Too many verification attempts. Please try again later.',
  },
});
