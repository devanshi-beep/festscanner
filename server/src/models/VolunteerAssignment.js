import mongoose from 'mongoose';

const volunteerAssignmentSchema = new mongoose.Schema(
  {
    volunteerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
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
    assignedGates: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Gate' }],
      default: [],
    },
    permissions: {
      canScan: { type: Boolean, default: true },
      canManualLookup: { type: Boolean, default: true },
      canSyncOffline: { type: Boolean, default: true },
    },
    scansCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

volunteerAssignmentSchema.index({ volunteerId: 1, eventId: 1 }, { unique: true });
volunteerAssignmentSchema.index({ organizationId: 1, eventId: 1 });

export const VolunteerAssignment = mongoose.model(
  'VolunteerAssignment',
  volunteerAssignmentSchema
);
