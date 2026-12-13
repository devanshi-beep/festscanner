import { Gate } from '../models/Gate.js';
import { Registration } from '../models/Registration.js';
import { ScanLog } from '../models/ScanLog.js';
import { SyncBatch } from '../models/SyncBatch.js';
import { Ticket } from '../models/Ticket.js';
import { VolunteerAssignment } from '../models/VolunteerAssignment.js';
import { AppError } from '../utils/AppError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { emitToEvent, getEventPresence } from '../services/socketService.js';

function toCsv(rows) {
  if (!rows || rows.length === 0) return '';
  const headers = Object.keys(rows[0]);
  const esc = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [headers.map(esc).join(','), ...rows.map((r) => headers.map((h) => esc(r[h])).join(','))].join(
    '\n'
  );
}

export const getEventAnalytics = asyncHandler(async (req, res) => {
  const eventId = req.event._id;

  const [
    gates,
    assignments,
    rejectedScans,
    recentScans,
    batchesWithConflicts,
    gateCounts,
    synchronizedCount,
    rejectedOfflineCount,
    failedBatchesCount,
    recentDeviceBatches,
    totalEntryScans,
    uniqueAdmittedTickets,
    checkedOutCount,
    currentOccupancy,
    duplicateAttempts,
  ] = await Promise.all([
    Gate.find({ eventId }).sort({ name: 1 }).lean(),
    VolunteerAssignment.find({ eventId, isActive: true }).lean(),
    ScanLog.countDocuments({
      eventId,
      verificationResult: {
        $in: [
          'rejected_duplicate',
          'rejected_invalid',
          'rejected_revoked',
          'rejected_wrong_event',
          'rejected_expired',
          'rejected_unauthorized_gate',
          'conflict_duplicate',
        ],
      },
    }),
    ScanLog.find({ eventId })
      .populate('gateId', 'name')
      .populate('volunteerId', 'name')
      .sort({ scannedAt: -1 })
      .limit(15)
      .lean(),
    SyncBatch.find({ eventId, 'conflicts.resolved': false }).lean(),
    ScanLog.aggregate([
      { $match: { eventId } },
      {
        $group: {
          _id: { gateId: '$gateId', result: '$verificationResult' },
          count: { $sum: 1 },
        },
      },
    ]),
    ScanLog.countDocuments({ eventId, syncStatus: 'synced', verificationResult: 'approved' }),
    ScanLog.countDocuments({
      eventId,
      syncStatus: { $in: ['synced', 'conflict'] },
      verificationResult: { $ne: 'approved' },
    }),
    SyncBatch.countDocuments({ eventId, processingStatus: 'failed' }),
    SyncBatch.find({ eventId })
      .populate('volunteerId', 'name email')
      .select('batchId deviceId volunteerId processingStatus summary createdAt')
      .sort({ createdAt: -1 })
      .limit(10)
      .lean(),
    ScanLog.countDocuments({ eventId, verificationResult: { $ne: 'checkout' } }),
    Ticket.countDocuments({ eventId, status: 'checked_in' }),
    Ticket.countDocuments({ eventId, status: 'checked_in', checkedOutAt: { $ne: null } }),
    Ticket.countDocuments({ eventId, status: 'checked_in', checkedOutAt: null }),
    ScanLog.countDocuments({
      eventId,
      verificationResult: { $in: ['rejected_duplicate', 'conflict_duplicate'] },
    }),
  ]);

  const presence = getEventPresence(eventId);

  let openConflictsCount = 0;
  for (const batch of batchesWithConflicts) {
    openConflictsCount += (batch.conflicts || []).filter((c) => !c.resolved).length;
  }

  const gateStats = gates.map((gate) => {
    const gid = String(gate._id);
    let checkedIn = 0;
    let rejected = 0;
    for (const row of gateCounts) {
      if (String(row._id.gateId) !== gid) continue;
      if (row._id.result === 'approved') checkedIn += row.count;
      else rejected += row.count;
    }
    const assignedVolunteers = assignments.filter((a) =>
      a.assignedGates.some((g) => String(g) === gid)
    ).length;

    return {
      _id: gate._id,
      name: gate.name,
      location: gate.location,
      status: gate.status,
      assignedVolunteers,
      checkedIn,
      rejected,
    };
  });

  res.json({
    success: true,
    data: {
      event: {
        _id: req.event._id,
        name: req.event.name,
        capacity: req.event.capacity,
      },
      summary: {
        totalRegistrations: req.event.registeredCount,
        successfulCheckIns: req.event.checkedInCount,
        rejectedScans,
        pendingOfflineConflicts: openConflictsCount,
        totalEntryScans,
        uniqueAdmittedTickets,
        checkedOutCount,
        currentOccupancy,
        duplicateAttempts,
      },
      presence,
      syncStats: {
        synchronizedCount,
        rejectedOfflineCount,
        failedBatchesCount,
        devicesWithConflictOrPending: batchesWithConflicts.length,
        recentDeviceBatches,
      },
      gateStats,
      recentScans,
    },
  });
});

export const listEventConflicts = asyncHandler(async (req, res) => {
  const batches = await SyncBatch.find({
    eventId: req.event._id,
    'conflicts.0': { $exists: true },
  })
    .populate('volunteerId', 'name email')
    .sort({ createdAt: -1 })
    .lean();

  const logIds = [];
  for (const b of batches) {
    for (const c of b.conflicts || []) {
      if (c.firstScanLogId) logIds.push(c.firstScanLogId);
      if (c.conflictingScanLogId) logIds.push(c.conflictingScanLogId);
    }
  }

  const logs = logIds.length
    ? await ScanLog.find({ _id: { $in: logIds } })
        .populate('gateId', 'name')
        .populate('volunteerId', 'name email')
        .lean()
    : [];
  const logMap = new Map(logs.map((l) => [String(l._id), l]));

  const conflicts = [];
  for (const batch of batches) {
    for (const conf of batch.conflicts || []) {
      const firstScan = conf.firstScanLogId ? logMap.get(String(conf.firstScanLogId)) || null : null;
      const conflictingScan = conf.conflictingScanLogId
        ? logMap.get(String(conf.conflictingScanLogId)) || null
        : null;
      conflicts.push({
        batchMongoId: batch._id,
        batchId: batch.batchId,
        deviceId: batch.deviceId,
        volunteer: batch.volunteerId,
        attendeeName: conflictingScan?.attendeeName || firstScan?.attendeeName || '',
        firstScan: firstScan
          ? {
              gateName: firstScan.gateId?.name || firstScan.gateName || 'Event Gate',
              scannedAt: firstScan.scannedAt,
              volunteerName: firstScan.volunteerId?.name || '',
              deviceId: firstScan.deviceId,
            }
          : null,
        conflictingScan: conflictingScan
          ? {
              gateName: conflictingScan.gateId?.name || conflictingScan.gateName || 'Event Gate',
              scannedAt: conflictingScan.scannedAt,
              volunteerName: conflictingScan.volunteerId?.name || '',
              deviceId: conflictingScan.deviceId,
            }
          : null,
        ...conf,
      });
    }
  }

  res.json({
    success: true,
    data: { conflicts },
  });
});

export const resolveEventConflict = asyncHandler(async (req, res) => {
  const { batchId, conflictId } = req.params;
  const { resolutionNote } = req.body;

  const batch = await SyncBatch.findOne({ _id: batchId, eventId: req.event._id });
  if (!batch) {
    throw new AppError('Sync batch not found for this event', 404, 'BATCH_NOT_FOUND');
  }

  const conflict = batch.conflicts.id(conflictId);
  if (!conflict) {
    throw new AppError('Conflict record not found', 404, 'CONFLICT_NOT_FOUND');
  }

  conflict.resolved = true;
  conflict.resolutionNote = resolutionNote;
  conflict.resolvedBy = req.user._id;
  conflict.resolvedAt = new Date();

  await batch.save();
  emitToEvent(req.event._id, 'conflict:resolved', {
    batchId: batch.batchId,
    conflictId: conflict._id,
  });
  res.json({
    success: true,
    data: { conflict },
  });
});

export const exportEventReport = asyncHandler(async (req, res) => {
  const type = String(req.query.type || 'registrations');
  const eventId = req.event._id;
  const { dateFrom, dateTo, gateId, ticketStatus, attendanceStatus } = req.query;

  const dateFilter = {};
  if (dateFrom) dateFilter.$gte = new Date(dateFrom);
  if (dateTo) dateFilter.$lte = new Date(dateTo);
  const hasDateFilter = Object.keys(dateFilter).length > 0;

  let rows = [];

  if (type === 'registrations' || type === 'confirmed_attendees') {
    const regFilter = { eventId };
    if (hasDateFilter) regFilter.registeredAt = dateFilter;

    const regs = await Registration.find(regFilter).sort({ registeredAt: -1 }).lean();
    const ticketFilter = { eventId };
    if (type === 'confirmed_attendees') {
      ticketFilter.status = 'checked_in';
    } else if (ticketStatus) {
      ticketFilter.status = String(ticketStatus);
    }
    if (gateId && type === 'confirmed_attendees') {
      ticketFilter.checkedInGateId = gateId;
    }

    const tickets = await Ticket.find(ticketFilter)
      .populate('checkedInGateId', 'name')
      .select('registrationId ticketId status checkedInAt checkedOutAt checkedInGateId')
      .lean();
    const tMap = new Map(tickets.map((t) => [String(t.registrationId), t]));

    rows = regs
      .map((r) => {
        const t = tMap.get(String(r._id));
        if (!t && (type === 'confirmed_attendees' || ticketStatus)) return null;
        if (attendanceStatus === 'checked_in' && t?.status !== 'checked_in') return null;
        if (attendanceStatus === 'not_checked_in' && t?.status === 'checked_in') return null;
        if (attendanceStatus === 'checked_out' && !t?.checkedOutAt) return null;

        return {
          registrationId: r.registrationId,
          name: r.attendee.name,
          email: r.attendee.email,
          externalId: r.attendee.externalId || '',
          department: r.attendee.department || '',
          year: r.attendee.year || '',
          ticketId: t?.ticketId || '',
          ticketStatus: t?.status || '',
          entryGate: t?.checkedInGateId?.name || '',
          checkedInAt: t?.checkedInAt ? new Date(t.checkedInAt).toISOString() : '',
          checkedOutAt: t?.checkedOutAt ? new Date(t.checkedOutAt).toISOString() : '',
          registeredAt: new Date(r.registeredAt).toISOString(),
        };
      })
      .filter(Boolean);
  } else if (
    type === 'attendance' ||
    type === 'scan_history' ||
    type === 'rejected_scans' ||
    type === 'duplicate_attempts'
  ) {
    const scanFilter = { eventId };
    if (hasDateFilter) scanFilter.scannedAt = dateFilter;
    if (gateId) scanFilter.gateId = gateId;

    if (type === 'rejected_scans') {
      scanFilter.verificationResult = {
        $in: [
          'rejected_duplicate',
          'rejected_invalid',
          'rejected_revoked',
          'rejected_wrong_event',
          'rejected_expired',
          'rejected_unauthorized_gate',
          'conflict_duplicate',
        ],
      };
    } else if (type === 'duplicate_attempts') {
      scanFilter.verificationResult = { $in: ['rejected_duplicate', 'conflict_duplicate'] };
    }

    const scans = await ScanLog.find(scanFilter)
      .populate('gateId', 'name')
      .populate('volunteerId', 'name email')
      .sort({ scannedAt: -1 })
      .lean();
    rows = scans.map((s) => ({
      ticketId: s.ticketId,
      attendeeName: s.attendeeName || '',
      gate: s.gateId?.name || s.gateName || 'Unspecified',
      volunteer: s.volunteerId?.name || '',
      deviceId: s.deviceId || '',
      verificationResult: s.verificationResult,
      syncStatus: s.syncStatus,
      reason: s.reason,
      scannedAt: new Date(s.scannedAt).toISOString(),
    }));
  } else if (type === 'conflicts') {
    const batchFilter = { eventId, 'conflicts.0': { $exists: true } };
    if (hasDateFilter) batchFilter.createdAt = dateFilter;
    const batches = await SyncBatch.find(batchFilter)
      .populate('volunteerId', 'name email')
      .lean();
    for (const b of batches) {
      for (const c of b.conflicts || []) {
        rows.push({
          batchId: b.batchId,
          deviceId: b.deviceId,
          volunteer: b.volunteerId?.name || '',
          ticketId: c.ticketId,
          conflictCategory: c.conflictCategory || 'already_admitted_online',
          reason: c.reason,
          resolved: c.resolved,
          resolutionNote: c.resolutionNote || '',
          createdAt: b.createdAt ? new Date(b.createdAt).toISOString() : '',
        });
      }
    }
  } else if (type === 'volunteer_activity') {
    const assignments = await VolunteerAssignment.find({ eventId })
      .populate('volunteerId', 'name email')
      .populate('assignedGates', 'name')
      .lean();
    for (const a of assignments) {
      rows.push({
        volunteerName: a.volunteerId?.name || '',
        volunteerEmail: a.volunteerId?.email || '',
        assignedGates: (a.assignedGates || []).map((g) => g.name).join(' | ') || 'All Gates',
        scansCount: a.scansCount || 0,
        status: a.isActive ? 'Active' : 'Suspended',
        canScan: a.permissions?.canScan !== false,
        canManualLookup: a.permissions?.canManualLookup !== false,
        canSyncOffline: a.permissions?.canSyncOffline !== false,
      });
    }
  } else {
    throw new AppError('Unsupported report type', 400, 'INVALID_REPORT_TYPE');
  }

  const csv = toCsv(rows);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${req.event.slug}-${type}.csv"`);
  res.send(csv);
});
