import { getQrKeyPair } from '../config/crypto.js';
import { Gate } from '../models/Gate.js';
import { ScanLog } from '../models/ScanLog.js';
import { Ticket } from '../models/Ticket.js';
import {
  processOfflineSyncBatch,
  verifyAndCheckInOnline,
  verifyAndCheckOut,
} from '../services/checkinService.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const getPublicKey = asyncHandler(async (_req, res) => {
  const { publicKeySpkiBase64, publicKeyRawBase64 } = getQrKeyPair();
  res.json({
    success: true,
    data: {
      algorithm: 'Ed25519',
      publicKeySpkiBase64,
      publicKeyRawBase64,
    },
  });
});

export const getOfflineBundle = asyncHandler(async (req, res) => {
  const { publicKeyRawBase64 } = getQrKeyPair();
  const [gates, tickets] = await Promise.all([
    Gate.find({ eventId: req.event._id }).select('name location status'),
    Ticket.find({ eventId: req.event._id })
      .select('ticketId status expiresAt')
      .lean(),
  ]);

  const assignment = req.volunteerAssignment || null;
  const authExpiresAt = new Date(Date.now() + 24 * 3600_000).toISOString();

  res.json({
    success: true,
    data: {
      event: {
        _id: req.event._id,
        name: req.event.name,
        category: req.event.category,
        venue: req.event.venue,
        startTime: req.event.startTime,
        endTime: req.event.endTime,
        offlinePolicy: req.event.offlinePolicy || 'provisional',
        updatedAt: req.event.updatedAt,
      },
      bundleVersion: req.event.updatedAt?.toISOString() || new Date().toISOString(),
      publicKeyRawBase64,
      gates,
      volunteerAuthorization: {
        volunteerId: req.user._id,
        role: req.user.role,
        assignedGates: assignment?.assignedGates || [],
        permissions: assignment?.permissions || {
          canScan: true,
          canManualLookup: true,
          canSyncOffline: true,
        },
        expiresAt: authExpiresAt,
      },
      revokedTicketIds: tickets.filter((t) => t.status === 'revoked').map((t) => t.ticketId),
      tickets: tickets.map((t) => ({
        ticketId: t.ticketId,
        status: t.status,
        expiresAt: t.expiresAt,
      })),
      generatedAt: new Date().toISOString(),
    },
  });
});

export const scanOnline = asyncHandler(async (req, res) => {
  const { gateId, qrToken, ticketId, clientScanId, deviceId } = req.body;

  const outcome = await verifyAndCheckInOnline({
    event: req.event,
    volunteerUser: req.user,
    gateId,
    qrToken,
    ticketId,
    clientScanId,
    deviceId,
  });

  res.status(outcome.statusCode || (outcome.approved ? 200 : 409)).json({
    success: outcome.approved,
    data: {
      approved: outcome.approved,
      duplicateRetry: Boolean(outcome.duplicateRetry),
      result: outcome.result,
      reason: outcome.reason,
      ticketId: outcome.ticketId,
      eventName: outcome.eventName || req.event?.name || '',
      gateName: outcome.gateName || 'Unspecified Gate',
      previousScan: outcome.previousScan || null,
      attendee: outcome.attendee || null,
      scanLog: outcome.scanLog,
    },
  });
});

export const checkOutTicket = asyncHandler(async (req, res) => {
  const { gateId, qrToken, ticketId, deviceId } = req.body;
  const outcome = await verifyAndCheckOut({
    event: req.event,
    actorUser: req.user,
    gateId,
    qrToken,
    ticketId,
    deviceId,
  });

  res.status(200).json({
    success: true,
    data: outcome,
  });
});

export const syncOffline = asyncHandler(async (req, res) => {
  const { deviceId, batchId, records } = req.body;

  const batch = await processOfflineSyncBatch({
    event: req.event,
    volunteerUser: req.user,
    deviceId,
    batchId,
    records,
  });

  res.json({
    success: true,
    data: { batch },
  });
});

export const getScanHistory = asyncHandler(async (req, res) => {
  const filter = { eventId: req.event._id };
  if (req.user.role === 'volunteer') {
    filter.volunteerId = req.user._id;
  } else if (req.query.volunteerId) {
    filter.volunteerId = req.query.volunteerId;
  }
  if (req.query.gateId) {
    filter.gateId = req.query.gateId;
  }
  if (req.query.result) {
    if (req.query.result === 'rejected') {
      filter.verificationResult = { $ne: 'approved' };
    } else {
      filter.verificationResult = req.query.result;
    }
  }

  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
  const skip = (page - 1) * limit;

  const [scans, total] = await Promise.all([
    ScanLog.find(filter)
      .populate('gateId', 'name')
      .populate('volunteerId', 'name email')
      .sort({ scannedAt: -1 })
      .skip(skip)
      .limit(limit),
    ScanLog.countDocuments(filter),
  ]);

  res.json({
    success: true,
    data: {
      scans,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    },
  });
});
