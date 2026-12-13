import mongoose from 'mongoose';

const passwordResetOtpSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    portalRole: {
      type: String,
      enum: ['organizer', 'attendee'],
      required: true,
    },
    otpHash: {
      type: String,
      required: true,
      select: false,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    attempts: {
      type: Number,
      default: 0,
      min: 0,
    },
    maxAttempts: {
      type: Number,
      default: 5,
    },
    usedAt: {
      type: Date,
      default: null,
    },
    invalidated: {
      type: Boolean,
      default: false,
    },
    resetAuthorizationHash: {
      type: String,
      default: null,
      select: false,
    },
    resetAuthorizationExpiresAt: {
      type: Date,
      default: null,
    },
    resetCompletedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

// Automatically expire old OTP records cleanly via MongoDB TTL index
passwordResetOtpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 3600 });
passwordResetOtpSchema.index({ email: 1, portalRole: 1, createdAt: -1 });
passwordResetOtpSchema.index({ resetAuthorizationHash: 1 });

export const PasswordResetOtp = mongoose.model('PasswordResetOtp', passwordResetOtpSchema);
