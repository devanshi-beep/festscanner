import { z } from 'zod';

const optionalTrimmedString = (max) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((val) => (val && val.length > 0 ? val : undefined));

export const registerSchema = {
  body: z.object({
    name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
    email: z.string().trim().email('Valid email is required').toLowerCase(),
    password: z.string().min(8, 'Password must be at least 8 characters').max(128),
    studentId: optionalTrimmedString(40),
    department: optionalTrimmedString(100),
    year: optionalTrimmedString(40),
    phone: optionalTrimmedString(25),
  }),
};

export const registerOrganizerSchema = {
  body: z.object({
    name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
    email: z.string().trim().email('Valid email is required').toLowerCase(),
    password: z.string().min(8, 'Password must be at least 8 characters').max(128),
    organizationName: z
      .string()
      .trim()
      .min(2, 'Organization name must be at least 2 characters')
      .max(120),
    organizationDescription: optionalTrimmedString(500),
  }),
};

export const loginSchema = {
  body: z.object({
    email: z.string().trim().email('Valid email is required').toLowerCase(),
    password: z.string().min(1, 'Password is required').max(128),
    portalRole: z
      .enum(['attendee', 'student', 'volunteer', 'organizer', 'admin'])
      .optional(),
  }),
};

export const updateProfileSchema = {
  body: z.object({
    name: z.string().trim().min(2).max(100).optional(),
    studentId: optionalTrimmedString(40),
    department: optionalTrimmedString(100),
    year: optionalTrimmedString(40),
    phone: optionalTrimmedString(25),
  }),
};

export const forgotPasswordSchema = {
  body: z.object({
    email: z.string().trim().email('Valid email is required').toLowerCase(),
  }),
};

export const resetPasswordSchema = {
  body: z.object({
    token: z.string().trim().min(16, 'Reset token is required'),
    newPassword: z.string().min(8, 'New password must be at least 8 characters').max(128),
  }),
};

const strongPasswordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128)
  .refine((val) => /[A-Za-z]/.test(val) && /[\d\W_]/.test(val), {
    message: 'Password must include at least one letter and one number or symbol',
  });

export const requestOtpSchema = {
  body: z.object({
    email: z.string().trim().email('Valid email address is required').toLowerCase(),
    portalRole: z.enum(['organizer', 'attendee']).default('attendee'),
  }),
};

export const verifyOtpSchema = {
  body: z.object({
    email: z.string().trim().email('Valid email address is required').toLowerCase(),
    otp: z
      .string()
      .trim()
      .regex(/^\d{6}$/, 'Enter the 6-digit verification code'),
    portalRole: z.enum(['organizer', 'attendee']).default('attendee'),
  }),
};

export const completeOtpResetSchema = {
  body: z
    .object({
      resetToken: z.string().trim().min(20, 'Reset authorization token is required'),
      newPassword: strongPasswordSchema,
      confirmPassword: z.string().min(8, 'Confirm password is required').max(128),
    })
    .refine((data) => data.newPassword === data.confirmPassword, {
      message: 'Passwords do not match',
      path: ['confirmPassword'],
    }),
};

export const volunteerResetRequestSchema = {
  body: z.object({
    email: z.string().trim().email('Valid volunteer email address is required').toLowerCase(),
  }),
};

export const completeFirstLoginSchema = {
  body: z
    .object({
      newPassword: strongPasswordSchema,
      confirmPassword: z.string().min(8, 'Confirm password is required').max(128),
    })
    .refine((data) => data.newPassword === data.confirmPassword, {
      message: 'Passwords do not match',
      path: ['confirmPassword'],
    }),
};
