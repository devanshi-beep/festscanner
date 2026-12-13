import mongoose from 'mongoose';

const registrationSchema = new mongoose.Schema(
  {
    registrationId: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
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
    enforceUniqueEmail: {
      type: Boolean,
      default: true,
    },
    attendee: {
      name: { type: String, required: true, trim: true, maxlength: 120 },
      email: { type: String, required: true, lowercase: true, trim: true },
      externalId: { type: String, trim: true, uppercase: true, default: '' },
      department: { type: String, trim: true, default: '' },
      year: { type: String, trim: true, default: '' },
      phone: { type: String, trim: true, default: '' },
      customResponses: { type: mongoose.Schema.Types.Mixed, default: {} },
    },
    status: {
      type: String,
      enum: ['confirmed', 'cancelled', 'waitlisted'],
      default: 'confirmed',
      index: true,
    },
    registeredAt: {
      type: Date,
      default: Date.now,
    },
  },
  { timestamps: true }
);

// Enforces 1 registration per email per event when event's duplicate prevention is enabled
registrationSchema.index(
  { eventId: 1, 'attendee.email': 1 },
  { unique: true, partialFilterExpression: { enforceUniqueEmail: true } }
);
registrationSchema.index({ organizationId: 1, eventId: 1, registeredAt: -1 });

export const Registration = mongoose.model('Registration', registrationSchema);
