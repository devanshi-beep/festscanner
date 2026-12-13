import mongoose from 'mongoose';

const scanLogSchema = new mongoose.Schema(
  {
    clientScanId: {
      type: String,
      trim: true,
      default: undefined,
    },
    ticketRef: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Ticket',
      default: null,
    },
    ticketId: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
    },
    attendeeName: {
      type: String,
      trim: true,
      default: '',
    },
    gateName: {
      type: String,
      trim: true,
      default: '',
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
      index: true,
    },
    gateId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Gate',
      default: null,
      index: true,
    },
    deviceId: {
      type: String,
      trim: true,
      default: 'web-scanner',
    },
    scannedAt: {
      type: Date,
      default: Date.now,
    },
    verificationResult: {
      type: String,
      enum: [
        'approved',
        'provisional',
        'rejected_duplicate',
        'rejected_invalid',
        'rejected_revoked',
        'rejected_wrong_event',
        'rejected_expired',
        'rejected_unauthorized_gate',
        'conflict_duplicate',
        'checkout',
      ],
      required: true,
      index: true,
    },
    reason: {
      type: String,
      trim: true,
      default: '',
    },
    syncStatus: {
      type: String,
      enum: ['online', 'synced', 'conflict'],
      default: 'online',
    },
    syncBatchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'SyncBatch',
      default: null,
    },
  },
  { timestamps: true }
);

scanLogSchema.index(
  { clientScanId: 1 },
  { unique: true, partialFilterExpression: { clientScanId: { $type: 'string' } } }
);
scanLogSchema.index({ organizationId: 1, eventId: 1, scannedAt: -1 });

export const ScanLog = mongoose.model('ScanLog', scanLogSchema);
