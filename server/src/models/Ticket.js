import mongoose from 'mongoose';

const ticketSchema = new mongoose.Schema(
  {
    ticketId: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
    },
    registrationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Registration',
      required: true,
      unique: true,
    },
    eventId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Event',
      required: true,
      index: true,
    },
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      index: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    crypto: {
      version: { type: Number, default: 1 },
      algorithm: { type: String, default: 'Ed25519' },
      nonce: { type: String, required: true },
      payload: { type: String, required: true },
      signature: { type: String, required: true },
    },
    status: {
      type: String,
      enum: ['valid', 'checked_in', 'revoked', 'expired'],
      default: 'valid',
      index: true,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    checkedInAt: {
      type: Date,
      default: null,
    },
    checkedInBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    checkedInGateId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Gate',
      default: null,
    },
    checkedOutAt: {
      type: Date,
      default: null,
    },
    checkedOutBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    checkedOutGateId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Gate',
      default: null,
    },
    isProvisional: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true }
);

ticketSchema.index({ eventId: 1, status: 1 });
ticketSchema.index({ organizationId: 1, eventId: 1 });

export const Ticket = mongoose.model('Ticket', ticketSchema);
