import crypto from 'node:crypto';
import { Event } from '../models/Event.js';
import { Gate } from '../models/Gate.js';
import { Registration } from '../models/Registration.js';
import { ScanLog } from '../models/ScanLog.js';
import { SyncBatch } from '../models/SyncBatch.js';
import { Ticket } from '../models/Ticket.js';
import { VolunteerAssignment } from '../models/VolunteerAssignment.js';
import { parseAndVerifyQrToken } from './qrService.js';
import { emitToEvent, emitToUser } from './socketService.js';
import { AppError } from '../utils/AppError.js';

async function createScanLogIdempotent(payload) {
  try {
    return await ScanLog.create(payload);
  } catch (err) {
    if (err?.code === 11000 && payload.clientScanId) {
      const existing = await ScanLog.findOne({ clientScanId: payload.clientScanId });
      if (existing) return existing;
    }
    throw err;
  }
}

/**
 * Performs atomic online ticket verification & redemption.
 * Ensures two simultaneous scans at different gates can never both admit the same ticket.
 */
export async function verifyAndCheckInOnline({
  event,
  volunteerUser,
  gateId = null,
  qrToken = '',
  ticketId = '',
  clientScanId = undefined,
  deviceId = 'web-scanner',
}) {
  // Idempotency guard if client retried an online request with the same clientScanId
  if (clientScanId) {
    const existingLog = await ScanLog.findOne({ clientScanId }).populate('gateId', 'name');
    if (existingLog) {
      return {
        approved: existingLog.verificationResult === 'approved',
        duplicateRetry: true,
        statusCode: existingLog.verificationResult === 'approved' ? 200 : 409,
        result: existingLog.verificationResult,
        reason: existingLog.reason,
        ticketId: existingLog.ticketId,
        eventName: event.name,
        gateName: existingLog.gateId?.name || existingLog.gateName || 'Event Gate',
        attendee: existingLog.attendeeName ? { name: existingLog.attendeeName } : null,
        scanLog: existingLog,
      };
    }
  }

  let gate = null;
  if (gateId) {
    gate = await Gate.findOne({ _id: gateId, eventId: event._id });
    if (!gate) {
      throw new AppError('Gate does not belong to this event', 400, 'INVALID_GATE_FOR_EVENT');
    }
    if (gate.status !== 'open') {
      throw new AppError(`Gate "${gate.name}" is currently ${gate.status}`, 409, 'GATE_NOT_OPEN');
    }
  }

  let resolvedTicketCode = ticketId ? ticketId.trim().toUpperCase() : '';

  if (qrToken) {
    const verified = parseAndVerifyQrToken(qrToken);
    if (!verified.valid) {
      const isExpired = verified.code === 'TICKET_EXPIRED';
      const resultCode = isExpired ? 'rejected_expired' : 'rejected_invalid';
      const statusCode = isExpired ? 410 : 400;
      const log = await createScanLogIdempotent({
        clientScanId,
        ticketId: resolvedTicketCode || (isExpired ? 'EXPIRED-QR' : 'INVALID-QR'),
        gateName: gate?.name || '',
        eventId: event._id,
        organizationId: event.organizationId,
        volunteerId: volunteerUser._id,
        gateId: gate?._id || null,
        deviceId,
        verificationResult: resultCode,
        reason: verified.reason,
        syncStatus: 'online',
      });
      emitToEvent(event._id, 'scan:logged', { scanLog: log });
      return {
        approved: false,
        statusCode,
        result: resultCode,
        reason: verified.reason,
        ticketId: log.ticketId,
        eventName: event.name,
        gateName: gate?.name || 'Unspecified Gate',
        scanLog: log,
      };
    }

    if (String(verified.claims.eid) !== String(event._id)) {
      const log = await createScanLogIdempotent({
        clientScanId,
        ticketId: verified.claims.tid,
        gateName: gate?.name || '',
        eventId: event._id,
        organizationId: event.organizationId,
        volunteerId: volunteerUser._id,
        gateId: gate?._id || null,
        deviceId,
        verificationResult: 'rejected_wrong_event',
        reason: 'Ticket belongs to a different event',
        syncStatus: 'online',
      });
      emitToEvent(event._id, 'scan:logged', { scanLog: log });
      return {
        approved: false,
        statusCode: 403,
        result: 'rejected_wrong_event',
        reason: 'Ticket belongs to a different event',
        ticketId: verified.claims.tid,
        eventName: event.name,
        gateName: gate?.name || 'Unspecified Gate',
        scanLog: log,
      };
    }

    resolvedTicketCode = String(verified.claims.tid).toUpperCase();
  }

  if (!resolvedTicketCode) {
    throw new AppError('Provide either qrToken or ticketId', 400, 'MISSING_TICKET_INPUT');
  }

  // Strictly scope lookup to THIS event
  const ticket = await Ticket.findOne({
    ticketId: resolvedTicketCode,
    eventId: event._id,
  });

  if (!ticket) {
    const log = await createScanLogIdempotent({
      clientScanId,
      ticketId: resolvedTicketCode,
      gateName: gate?.name || '',
      eventId: event._id,
      organizationId: event.organizationId,
      volunteerId: volunteerUser._id,
      gateId: gate?._id || null,
      deviceId,
      verificationResult: 'rejected_invalid',
      reason: 'Ticket not found for this event',
      syncStatus: 'online',
    });
    emitToEvent(event._id, 'scan:logged', { scanLog: log });
    return {
      approved: false,
      statusCode: 404,
      result: 'rejected_invalid',
      reason: 'Ticket not found for this event',
      ticketId: resolvedTicketCode,
      eventName: event.name,
      gateName: gate?.name || 'Unspecified Gate',
      scanLog: log,
    };
  }

  const registration = await Registration.findById(ticket.registrationId);
  const attendeeName = registration?.attendee?.name || '';

  if (ticket.status === 'expired' || (ticket.expiresAt && ticket.expiresAt.getTime() < Date.now())) {
    const log = await createScanLogIdempotent({
      clientScanId,
      ticketRef: ticket._id,
      ticketId: ticket.ticketId,
      attendeeName,
      gateName: gate?.name || '',
      eventId: event._id,
      organizationId: event.organizationId,
      volunteerId: volunteerUser._id,
      gateId: gate?._id || null,
      deviceId,
      verificationResult: 'rejected_expired',
      reason: 'Ticket has expired',
      syncStatus: 'online',
    });
    emitToEvent(event._id, 'scan:logged', { scanLog: log });
    return {
      approved: false,
      statusCode: 410,
      result: 'rejected_expired',
      reason: 'Ticket has expired',
      ticketId: ticket.ticketId,
      eventName: event.name,
      gateName: gate?.name || 'Unspecified Gate',
      attendee: registration?.attendee || null,
      scanLog: log,
    };
  }

  if (ticket.status === 'revoked' || registration?.status === 'cancelled') {
    const reason =
      registration?.status === 'cancelled'
        ? 'Registration/ticket has been cancelled'
        : 'Ticket was revoked by an organizer';
    const log = await createScanLogIdempotent({
      clientScanId,
      ticketRef: ticket._id,
      ticketId: ticket.ticketId,
      attendeeName,
      gateName: gate?.name || '',
      eventId: event._id,
      organizationId: event.organizationId,
      volunteerId: volunteerUser._id,
      gateId: gate?._id || null,
      deviceId,
      verificationResult: 'rejected_revoked',
      reason,
      syncStatus: 'online',
    });
    emitToEvent(event._id, 'scan:logged', { scanLog: log });
    return {
      approved: false,
      statusCode: 403,
      result: 'rejected_revoked',
      reason,
      ticketId: ticket.ticketId,
      eventName: event.name,
      gateName: gate?.name || 'Unspecified Gate',
      attendee: registration?.attendee || null,
      scanLog: log,
    };
  }

  // ATOMIC CHECK-AND-REDEEM: only one concurrent request can match status === 'valid'
  const redeemedTicket = await Ticket.findOneAndUpdate(
    { _id: ticket._id, eventId: event._id, status: 'valid' },
    {
      $set: {
        status: 'checked_in',
        checkedInAt: new Date(),
        checkedInBy: volunteerUser._id,
        checkedInGateId: gate?._id || null,
        isProvisional: false,
      },
    },
    { new: true }
  );

  if (!redeemedTicket) {
    const [latestTicket, priorLog] = await Promise.all([
      Ticket.findById(ticket._id).populate('checkedInGateId', 'name').lean(),
      ScanLog.findOne({ ticketRef: ticket._id, verificationResult: 'approved' })
        .sort({ scannedAt: -1 })
        .select('gateName scannedAt')
        .lean(),
    ]);
    const priorAt = latestTicket?.checkedInAt || priorLog?.scannedAt || ticket.checkedInAt || null;
    const priorGateName = latestTicket?.checkedInGateId?.name || priorLog?.gateName || null;
    const priorTime = priorAt ? new Date(priorAt).toISOString() : 'earlier';
    const reason = priorGateName
      ? `Duplicate scan — already checked in at ${priorGateName} (${priorTime})`
      : `Duplicate scan — ticket already checked in (${priorTime})`;
    const log = await createScanLogIdempotent({
      clientScanId,
      ticketRef: ticket._id,
      ticketId: ticket.ticketId,
      attendeeName,
      gateName: gate?.name || '',
      eventId: event._id,
      organizationId: event.organizationId,
      volunteerId: volunteerUser._id,
      gateId: gate?._id || null,
      deviceId,
      verificationResult: 'rejected_duplicate',
      reason,
      syncStatus: 'online',
    });
    emitToEvent(event._id, 'scan:logged', { scanLog: log, attendee: registration?.attendee });
    return {
      approved: false,
      statusCode: 409,
      result: 'rejected_duplicate',
      reason,
      ticketId: ticket.ticketId,
      eventName: event.name,
      gateName: gate?.name || 'Unspecified Gate',
      previousScan: priorAt
        ? {
            checkedInAt: new Date(priorAt).toISOString(),
            gateName: priorGateName,
          }
        : null,
      attendee: registration?.attendee || null,
      scanLog: log,
    };
  }

  // Update atomic counters on Event and VolunteerAssignment
  const updatedEvent = await Event.findByIdAndUpdate(
    event._id,
    { $inc: { checkedInCount: 1 } },
    { new: true }
  );

  await VolunteerAssignment.findOneAndUpdate(
    { volunteerId: volunteerUser._id, eventId: event._id },
    { $inc: { scansCount: 1 } }
  );

  const log = await createScanLogIdempotent({
    clientScanId,
    ticketRef: redeemedTicket._id,
    ticketId: redeemedTicket.ticketId,
    attendeeName,
    gateName: gate?.name || '',
    eventId: event._id,
    organizationId: event.organizationId,
    volunteerId: volunteerUser._id,
    gateId: gate?._id || null,
    deviceId,
    verificationResult: 'approved',
    reason: 'Valid ticket — entry approved',
    syncStatus: 'online',
  });

  emitToEvent(event._id, 'scan:logged', {
    scanLog: log,
    attendee: registration?.attendee || null,
    checkedInCount: updatedEvent?.checkedInCount,
  });

  if (redeemedTicket.userId) {
    emitToUser(redeemedTicket.userId, 'ticket:checkedIn', {
      ticketId: redeemedTicket.ticketId,
      eventId: event._id,
      checkedInAt: redeemedTicket.checkedInAt,
    });
  }

  return {
    approved: true,
    statusCode: 200,
    result: 'approved',
    reason: 'Valid ticket — entry approved',
    ticketId: redeemedTicket.ticketId,
    eventName: event.name,
    gateName: gate?.name || 'Unspecified Gate',
    ticket: redeemedTicket,
    attendee: registration?.attendee || null,
    scanLog: log,
  };
}

/**
 * Explicit check-out transition so occupancy tracks attendees who remain inside
 * without allowing reuse of the one-time ticket for re-entry.
 */
export async function verifyAndCheckOut({
  event,
  actorUser,
  gateId = null,
  qrToken = '',
  ticketId = '',
  deviceId = 'web-scanner',
}) {
  let gate = null;
  if (gateId) {
    gate = await Gate.findOne({ _id: gateId, eventId: event._id });
    if (!gate) {
      throw new AppError('Gate does not belong to this event', 400, 'INVALID_GATE_FOR_EVENT');
    }
  }

  let resolvedTicketCode = ticketId ? ticketId.trim().toUpperCase() : '';
  if (qrToken) {
    const verified = parseAndVerifyQrToken(qrToken);
    if (!verified.valid) {
      throw new AppError(verified.reason, 400, 'INVALID_QR');
    }
    if (String(verified.claims.eid) !== String(event._id)) {
      throw new AppError('Ticket belongs to a different event', 403, 'WRONG_EVENT');
    }
    resolvedTicketCode = String(verified.claims.tid).toUpperCase();
  }

  if (!resolvedTicketCode) {
    throw new AppError('Provide either qrToken or ticketId', 400, 'MISSING_TICKET_INPUT');
  }

  const ticket = await Ticket.findOne({ ticketId: resolvedTicketCode, eventId: event._id });
  if (!ticket) {
    throw new AppError('Ticket not found for this event', 404, 'TICKET_NOT_FOUND');
  }

  const checkedOut = await Ticket.findOneAndUpdate(
    { _id: ticket._id, eventId: event._id, status: 'checked_in', checkedOutAt: null },
    {
      $set: {
        checkedOutAt: new Date(),
        checkedOutBy: actorUser._id,
        checkedOutGateId: gate?._id || null,
      },
    },
    { new: true }
  );

  if (!checkedOut) {
    const msg =
      ticket.checkedOutAt
        ? `Attendee already checked out at ${new Date(ticket.checkedOutAt).toLocaleTimeString()}`
        : 'Attendee must be checked in before recording a check-out';
    throw new AppError(msg, 409, 'CHECKOUT_INVALID_STATE');
  }

  const registration = await Registration.findById(ticket.registrationId)
    .select('attendee')
    .lean();

  const log = await ScanLog.create({
    ticketRef: checkedOut._id,
    ticketId: checkedOut.ticketId,
    attendeeName: registration?.attendee?.name || '',
    gateName: gate?.name || '',
    eventId: event._id,
    organizationId: event.organizationId,
    volunteerId: actorUser._id,
    gateId: gate?._id || null,
    deviceId,
    verificationResult: 'checkout',
    reason: 'Explicit attendee check-out recorded',
    syncStatus: 'online',
  });

  emitToEvent(event._id, 'scan:logged', {
    scanLog: log,
    attendee: registration?.attendee || null,
  });

  if (checkedOut.userId) {
    emitToUser(checkedOut.userId, 'ticket:checkedOut', {
      ticketId: checkedOut.ticketId,
      eventId: event._id,
      checkedOutAt: checkedOut.checkedOutAt,
    });
  }

  return {
    checkedOut: true,
    ticketId: checkedOut.ticketId,
    eventName: event.name,
    gateName: gate?.name || 'Exit Gate',
    checkedOutAt: checkedOut.checkedOutAt,
    attendee: registration?.attendee || null,
    scanLog: log,
  };
}

/**
 * Processes a batch of offline-recorded scans from a volunteer device,
 * enforcing idempotency via clientScanId and flagging multi-gate duplicates as conflicts.
 */
export async function processOfflineSyncBatch({
  event,
  volunteerUser,
  deviceId = 'offline-device',
  batchId = crypto.randomUUID(),
  records = [],
}) {
  const existingBatch = await SyncBatch.findOne({ batchId });
  if (existingBatch) {
    return existingBatch;
  }

  const batch = await SyncBatch.create({
    batchId,
    deviceId,
    eventId: event._id,
    organizationId: event.organizationId,
    volunteerId: volunteerUser._id,
    submittedRecords: records,
    processingStatus: 'processing',
    summary: { total: records.length, approved: 0, skippedDuplicateRetry: 0, conflicts: 0, rejected: 0 },
  });

  const summary = {
    total: records.length,
    approved: 0,
    skippedDuplicateRetry: 0,
    conflicts: 0,
    rejected: 0,
  };
  const conflicts = [];
  const [eventGates, volunteerAssignment] = await Promise.all([
    Gate.find({ eventId: event._id }).select('_id name').lean(),
    volunteerUser.role === 'volunteer'
      ? VolunteerAssignment.findOne({ volunteerId: volunteerUser._id, eventId: event._id, isActive: true }).lean()
      : null,
  ]);
  const gateMap = new Map(eventGates.map((g) => [String(g._id), g.name]));
  const permittedGateIds = (volunteerAssignment?.assignedGates || []).map((g) => String(g));

  for (const rec of records) {
    const clientScanId = rec.clientScanId || crypto.randomUUID();
    const rawGateId = rec.gateId ? String(rec.gateId) : null;
    const isValidEventGate = !rawGateId || gateMap.has(rawGateId);
    const isVolunteerGatePermitted =
      !rawGateId ||
      permittedGateIds.length === 0 ||
      permittedGateIds.includes(rawGateId);
    const recGateId = isValidEventGate ? rec.gateId || null : null;
    const recGateName = recGateId ? gateMap.get(String(recGateId)) || '' : '';

    // Idempotency check
    const alreadySynced = await ScanLog.findOne({ clientScanId });
    if (alreadySynced) {
      summary.skippedDuplicateRetry += 1;
      continue;
    }

    if (!isValidEventGate || !isVolunteerGatePermitted) {
      const scanDate = rec.scannedAt ? new Date(rec.scannedAt) : new Date();
      let ticketCode = rec.ticketId ? String(rec.ticketId).trim().toUpperCase() : 'UNKNOWN';
      if (rec.qrToken) {
        const parsed = parseAndVerifyQrToken(rec.qrToken);
        if (parsed.valid && parsed.claims?.tid) {
          ticketCode = String(parsed.claims.tid).toUpperCase();
        }
      }
      const unauthLog = await createScanLogIdempotent({
        clientScanId,
        ticketId: ticketCode,
        gateName: recGateName || 'Unauthorized Gate',
        eventId: event._id,
        organizationId: event.organizationId,
        volunteerId: volunteerUser._id,
        gateId: recGateId,
        deviceId,
        scannedAt: scanDate,
        verificationResult: 'rejected_unauthorized_gate',
        reason: 'Offline scan recorded at an unauthorized gate',
        syncStatus: 'conflict',
        syncBatchId: batch._id,
      });
      conflicts.push({
        ticketId: ticketCode,
        clientScanId,
        firstScanLogId: null,
        conflictingScanLogId: unauthLog._id,
        conflictCategory: 'unauthorized_gate',
        reason: 'Gate is unauthorized for this volunteer or does not belong to this event — requires organizer review',
        resolved: false,
      });
      summary.rejected += 1;
      summary.conflicts += 1;
      continue;
    }

    let resolvedCode = rec.ticketId ? String(rec.ticketId).trim().toUpperCase() : '';
    if (rec.qrToken) {
      const verified = parseAndVerifyQrToken(rec.qrToken);
      if (!verified.valid || String(verified.claims.eid) !== String(event._id)) {
        await createScanLogIdempotent({
          clientScanId,
          ticketId: resolvedCode || 'INVALID-QR',
          gateName: recGateName,
          eventId: event._id,
          organizationId: event.organizationId,
          volunteerId: volunteerUser._id,
          gateId: recGateId,
          deviceId,
          scannedAt: rec.scannedAt ? new Date(rec.scannedAt) : new Date(),
          verificationResult: verified.valid ? 'rejected_wrong_event' : 'rejected_invalid',
          reason: verified.valid ? 'Wrong event during offline sync' : verified.reason,
          syncStatus: 'synced',
          syncBatchId: batch._id,
        });
        summary.rejected += 1;
        continue;
      }
      resolvedCode = String(verified.claims.tid).toUpperCase();
    }

    const ticket = await Ticket.findOne({ ticketId: resolvedCode, eventId: event._id });
    if (!ticket) {
      await createScanLogIdempotent({
        clientScanId,
        ticketId: resolvedCode || 'UNKNOWN',
        gateName: recGateName,
        eventId: event._id,
        organizationId: event.organizationId,
        volunteerId: volunteerUser._id,
        gateId: recGateId,
        deviceId,
        scannedAt: rec.scannedAt ? new Date(rec.scannedAt) : new Date(),
        verificationResult: 'rejected_invalid',
        reason: 'Ticket not found for this event',
        syncStatus: 'synced',
        syncBatchId: batch._id,
      });
      summary.rejected += 1;
      continue;
    }

    const registration = await Registration.findById(ticket.registrationId)
      .select('attendee.name status')
      .lean();
    const attendeeName = registration?.attendee?.name || '';
    const scanDate = rec.scannedAt ? new Date(rec.scannedAt) : new Date();

    if (ticket.status === 'expired' || (ticket.expiresAt && ticket.expiresAt.getTime() < scanDate.getTime())) {
      await createScanLogIdempotent({
        clientScanId,
        ticketRef: ticket._id,
        ticketId: ticket.ticketId,
        attendeeName,
        gateName: recGateName,
        eventId: event._id,
        organizationId: event.organizationId,
        volunteerId: volunteerUser._id,
        gateId: recGateId,
        deviceId,
        scannedAt: scanDate,
        verificationResult: 'rejected_expired',
        reason: 'Ticket expired prior to offline scan',
        syncStatus: 'synced',
        syncBatchId: batch._id,
      });
      summary.rejected += 1;
      continue;
    }

    if (ticket.status === 'revoked' || registration?.status === 'cancelled') {
      await createScanLogIdempotent({
        clientScanId,
        ticketRef: ticket._id,
        ticketId: ticket.ticketId,
        attendeeName,
        gateName: recGateName,
        eventId: event._id,
        organizationId: event.organizationId,
        volunteerId: volunteerUser._id,
        gateId: recGateId,
        deviceId,
        scannedAt: scanDate,
        verificationResult: 'rejected_revoked',
        reason: 'Ticket revoked prior to sync',
        syncStatus: 'synced',
        syncBatchId: batch._id,
      });
      summary.rejected += 1;
      continue;
    }

    const redeemed = await Ticket.findOneAndUpdate(
      { _id: ticket._id, eventId: event._id, status: 'valid' },
      {
        $set: {
          status: 'checked_in',
          checkedInAt: scanDate,
          checkedInBy: volunteerUser._id,
          checkedInGateId: recGateId,
          isProvisional: false,
        },
      },
      { new: true }
    );

    if (redeemed) {
      await Event.findByIdAndUpdate(event._id, { $inc: { checkedInCount: 1 } });
      await VolunteerAssignment.findOneAndUpdate(
        { volunteerId: volunteerUser._id, eventId: event._id },
        { $inc: { scansCount: 1 } }
      );
      await createScanLogIdempotent({
        clientScanId,
        ticketRef: redeemed._id,
        ticketId: redeemed.ticketId,
        attendeeName,
        gateName: recGateName,
        eventId: event._id,
        organizationId: event.organizationId,
        volunteerId: volunteerUser._id,
        gateId: recGateId,
        deviceId,
        scannedAt: scanDate,
        verificationResult: 'approved',
        reason: 'Offline provisional entry synchronized',
        syncStatus: 'synced',
        syncBatchId: batch._id,
      });
      summary.approved += 1;
    } else {
      // Conflict: ticket was already admitted online or via an earlier offline sync
      const firstLog = await ScanLog.findOne({
        ticketRef: ticket._id,
        verificationResult: 'approved',
      }).sort({ scannedAt: 1 });

      const conflictLog = await createScanLogIdempotent({
        clientScanId,
        ticketRef: ticket._id,
        ticketId: ticket.ticketId,
        attendeeName,
        gateName: recGateName,
        eventId: event._id,
        organizationId: event.organizationId,
        volunteerId: volunteerUser._id,
        gateId: recGateId,
        deviceId,
        scannedAt: scanDate,
        verificationResult: 'conflict_duplicate',
        reason: 'Duplicate admission detected during offline sync',
        syncStatus: 'conflict',
        syncBatchId: batch._id,
      });

      const conflictCategory =
        firstLog?.syncStatus === 'online'
          ? 'already_admitted_online'
          : 'duplicate_offline_admission';

      conflicts.push({
        ticketId: ticket.ticketId,
        clientScanId,
        firstScanLogId: firstLog?._id || null,
        conflictingScanLogId: conflictLog._id,
        conflictCategory,
        reason: firstLog
          ? `Already admitted at ${firstLog.gateName || 'Event Gate'} (${new Date(firstLog.scannedAt).toLocaleTimeString()}) before ${recGateName || 'offline gate'} synced`
          : 'Ticket was already checked in before this offline batch synced',
        resolved: false,
      });
      summary.conflicts += 1;
    }
  }

  batch.summary = summary;
  batch.conflicts = conflicts;
  batch.processingStatus =
    conflicts.length > 0 ? 'completed_with_conflicts' : 'completed';
  await batch.save();

  if (conflicts.length > 0) {
    emitToEvent(event._id, 'conflict:detected', {
      batchId: batch.batchId,
      conflictsCount: conflicts.length,
    });
  }

  emitToEvent(event._id, 'sync:completed', { batchId: batch.batchId, summary });

  return batch;
}
