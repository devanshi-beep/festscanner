import mongoose from 'mongoose';

const conflictSchema = new mongoose.Schema(
  {
    ticketId: { type: String, required: true, uppercase: true, trim: true },
    clientScanId: { type: String, required: true },
    firstScanLogId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ScanLog',
      default: null,
    },
    conflictingScanLogId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ScanLog',
      required: true,
    },
    conflictCategory: {
      type: String,
      enum: [
        'already_admitted_online',
        'duplicate_offline_admission',
        'unauthorized_gate',
        'requires_organizer_review',
      ],
      default: 'already_admitted_online',
    },
    reason: { type: String, required: true },
    resolved: { type: Boolean, default: false },
    resolutionNote: { type: String, default: '' },
    resolvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    resolvedAt: { type: Date, default: null },
  },
  { _id: true }
);

const syncBatchSchema = new mongoose.Schema(
  {
    batchId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    deviceId: {
      type: String,
      required: true,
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
    volunteerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    submittedRecords: {
      type: [mongoose.Schema.Types.Mixed],
      default: [],
    },
    processingStatus: {
      type: String,
      enum: ['processing', 'completed', 'completed_with_conflicts', 'failed'],
      default: 'processing',
    },
    summary: {
      total: { type: Number, default: 0 },
      approved: { type: Number, default: 0 },
      skippedDuplicateRetry: { type: Number, default: 0 },
      conflicts: { type: Number, default: 0 },
      rejected: { type: Number, default: 0 },
    },
    conflicts: {
      type: [conflictSchema],
      default: [],
    },
  },
  { timestamps: true }
);

syncBatchSchema.index({ organizationId: 1, eventId: 1, createdAt: -1 });

export const SyncBatch = mongoose.model('SyncBatch', syncBatchSchema);
