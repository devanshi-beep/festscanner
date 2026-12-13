import { Gate } from '../models/Gate.js';
import { ScanLog } from '../models/ScanLog.js';
import { VolunteerAssignment } from '../models/VolunteerAssignment.js';
import { getEventPresence } from '../services/socketService.js';
import { AppError } from '../utils/AppError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const listEventGates = asyncHandler(async (req, res) => {
  const eventId = req.event._id;
  const [gates, assignments, scanAgg] = await Promise.all([
    Gate.find({ eventId }).sort({ name: 1 }).lean(),
    VolunteerAssignment.find({ eventId, isActive: true })
      .populate('volunteerId', 'name email')
      .lean(),
    ScanLog.aggregate([
      { $match: { eventId } },
      {
        $group: {
          _id: { gateId: '$gateId', result: '$verificationResult', syncStatus: '$syncStatus' },
          count: { $sum: 1 },
        },
      },
    ]),
  ]);

  const presence = getEventPresence(eventId);

  const enriched = gates.map((gate) => {
    const gid = String(gate._id);
    const assignedVolunteers = assignments.filter(
      (a) => a.assignedGates.length === 0 || a.assignedGates.some((g) => String(g) === gid)
    );

    let totalScans = 0;
    let approvedEntries = 0;
    let rejectedScans = 0;
    let pendingConflicts = 0;

    for (const row of scanAgg) {
      if (String(row._id.gateId) !== gid) continue;
      if (row._id.result !== 'checkout') totalScans += row.count;
      if (row._id.result === 'approved') approvedEntries += row.count;
      else if (row._id.result !== 'checkout') rejectedScans += row.count;
      if (row._id.syncStatus === 'conflict') pendingConflicts += row.count;
    }

    return {
      ...gate,
      assignedVolunteersCount: assignedVolunteers.length,
      assignedVolunteerNames: assignedVolunteers
        .map((a) => a.volunteerId?.name)
        .filter(Boolean),
      totalScans,
      approvedEntries,
      rejectedScans,
      pendingConflicts,
      connectedDevicesCount: presence.gateConnections[gid] || 0,
    };
  });

  res.json({
    success: true,
    data: { gates: enriched, presence },
  });
});

export const createEventGate = asyncHandler(async (req, res) => {
  const { name, location, status } = req.body;
  const gate = await Gate.create({
    name,
    location,
    status,
    eventId: req.event._id,
    organizationId: req.event.organizationId,
  });

  res.status(201).json({
    success: true,
    data: { gate },
  });
});

export const updateEventGate = asyncHandler(async (req, res) => {
  const gate = await Gate.findOne({ _id: req.params.gateId, eventId: req.event._id });
  if (!gate) {
    throw new AppError('Gate not found for this event', 404, 'GATE_NOT_FOUND');
  }

  const { name, location, status } = req.body;
  if (name !== undefined) gate.name = name;
  if (location !== undefined) gate.location = location;
  if (status !== undefined) gate.status = status;

  await gate.save();
  res.json({
    success: true,
    data: { gate },
  });
});
