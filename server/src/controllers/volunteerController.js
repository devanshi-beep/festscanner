import { Gate } from '../models/Gate.js';
import { ScanLog } from '../models/ScanLog.js';
import { User } from '../models/User.js';
import { VolunteerAssignment } from '../models/VolunteerAssignment.js';
import { VolunteerResetRequest } from '../models/VolunteerResetRequest.js';
import { emitToEvent, getEventPresence } from '../services/socketService.js';
import { AppError } from '../utils/AppError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { runWithTransaction } from '../utils/transaction.js';

export const listEventVolunteers = asyncHandler(async (req, res) => {
  const eventId = req.event._id;
  const [assignments, scanActivity, resetRequests] = await Promise.all([
    VolunteerAssignment.find({ eventId })
      .populate('volunteerId', 'name email role isActive accountStatus mustChangePassword lastPasswordResetAt')
      .populate('eventId', 'name')
      .populate('assignedGates', 'name location status')
      .sort({ createdAt: -1 })
      .lean(),
    ScanLog.aggregate([
      { $match: { eventId } },
      { $sort: { scannedAt: -1 } },
      {
        $group: {
          _id: '$volunteerId',
          lastScannedAt: { $first: '$scannedAt' },
          lastDeviceId: { $first: '$deviceId' },
          totalScansLogged: { $sum: 1 },
          rejectedScansLogged: {
            $sum: {
              $cond: [
                { $in: ['$verificationResult', ['approved', 'checkout']] },
                0,
                1,
              ],
            },
          },
        },
      },
    ]),
    VolunteerResetRequest.find({ eventId })
      .sort({ requestedAt: -1 })
      .lean(),
  ]);

  const actMap = new Map(scanActivity.map((a) => [String(a._id), a]));
  const presence = getEventPresence(eventId);
  const onlineMap = new Map(presence.onlineVolunteers.map((o) => [String(o.userId), o]));
  const resetMap = new Map();
  for (const r of resetRequests) {
    const vid = String(r.volunteerId);
    if (!resetMap.has(vid)) {
      resetMap.set(vid, r);
    }
  }

  const volunteers = assignments.map((assn) => {
    const vid = String(assn.volunteerId?._id || '');
    const stats = actMap.get(vid);
    const live = onlineMap.get(vid);
    const resetReq = resetMap.get(vid);

    return {
      ...assn,
      lastScannedAt: stats?.lastScannedAt || null,
      lastDeviceId: live?.deviceId || stats?.lastDeviceId || null,
      totalScansLogged: stats?.totalScansLogged || assn.scansCount || 0,
      rejectedScansLogged: stats?.rejectedScansLogged || 0,
      isOnline: Boolean(live),
      activeGateId: live?.gateId || null,
      passwordResetStatus: resetReq?.status || 'none',
      passwordResetRequestedAt: resetReq?.requestedAt || null,
      lastPasswordResetAt:
        assn.volunteerId?.lastPasswordResetAt || resetReq?.resolvedAt || null,
    };
  });

  res.json({
    success: true,
    data: { volunteers },
  });
});

export const listVolunteerScanHistory = asyncHandler(async (req, res) => {
  const assignment = await VolunteerAssignment.findOne({
    _id: req.params.assignmentId,
    eventId: req.event._id,
  }).populate('volunteerId', 'name email');

  if (!assignment) {
    throw new AppError('Volunteer assignment not found for this event', 404, 'ASSIGNMENT_NOT_FOUND');
  }

  const scans = await ScanLog.find({
    eventId: req.event._id,
    volunteerId: assignment.volunteerId._id,
  })
    .populate('gateId', 'name')
    .sort({ scannedAt: -1 })
    .limit(50)
    .lean();

  res.json({
    success: true,
    data: {
      volunteer: assignment.volunteerId,
      scans,
    },
  });
});

export const assignEventVolunteer = asyncHandler(async (req, res) => {
  const { name, email, password, onExistingVolunteer, assignedGates, permissions } = req.body;

  // Validate all assigned gates belong strictly to this event
  if (assignedGates && assignedGates.length > 0) {
    const validCount = await Gate.countDocuments({
      _id: { $in: assignedGates },
      eventId: req.event._id,
    });
    if (validCount !== assignedGates.length) {
      throw new AppError('One or more gates do not belong to this event', 400, 'INVALID_GATES');
    }
  }

  const existingUser = await User.findOne({ email }).select('+passwordHash');
  if (existingUser && existingUser.role !== 'volunteer') {
    throw new AppError(
      `Account ${email} already exists with role "${existingUser.role}" and cannot be assigned as a volunteer`,
      409,
      'ROLE_CONFLICT'
    );
  }

  let otherOrgActiveCount = 0;
  let shouldUpdateExistingPassword = false;

  if (existingUser) {
    const existingAssignment = await VolunteerAssignment.findOne({
      volunteerId: existingUser._id,
      eventId: req.event._id,
    });
    if (existingAssignment) {
      throw new AppError(
        `Volunteer ${email} is already assigned to this event. Use the volunteer table below to change gates, update access, or reset password.`,
        409,
        'ALREADY_ASSIGNED'
      );
    }

    otherOrgActiveCount = await VolunteerAssignment.countDocuments({
      volunteerId: existingUser._id,
      organizationId: { $ne: req.event.organizationId },
      isActive: true,
    });

    const passwordMatchesExisting =
      Boolean(password) && (await existingUser.comparePassword(password));

    if (password && !passwordMatchesExisting) {
      if (onExistingVolunteer === 'prompt') {
        if (otherOrgActiveCount > 0) {
          throw new AppError(
            `A volunteer account for ${email} already exists under another organization, so its password cannot be overwritten here. Use a different email for new credentials, or link it using its existing password.`,
            409,
            'EXISTING_VOLUNTEER_OTHER_ORG',
            { canUpdatePassword: false }
          );
        }
        throw new AppError(
          `A volunteer account for ${email} already exists in your organization. Choose whether to update their login password to the one you entered or keep their existing password.`,
          409,
          'EXISTING_VOLUNTEER_SAME_ORG',
          { canUpdatePassword: true }
        );
      }

      if (onExistingVolunteer === 'update') {
        if (otherOrgActiveCount > 0) {
          throw new AppError(
            `Cannot overwrite password for ${email} because that volunteer is active in another organization.`,
            403,
            'CROSS_ORG_PASSWORD_LOCKED'
          );
        }
        shouldUpdateExistingPassword = true;
      }
    }
  } else if (!password || password.length < 8) {
    throw new AppError(
      'Password must be at least 8 characters when creating a new volunteer account',
      400,
      'PASSWORD_REQUIRED'
    );
  }

  const assignment = await runWithTransaction(async (session) => {
    let volunteerUser = existingUser;
    if (!volunteerUser) {
      const passwordHash = await User.hashPassword(password);
      const [createdUser] = await User.create(
        [
          {
            name,
            email,
            passwordHash,
            role: 'volunteer',
            isActive: true,
            accountStatus: 'active',
          },
        ],
        session ? { session } : undefined
      );
      volunteerUser = createdUser;
    } else if (shouldUpdateExistingPassword) {
      volunteerUser.name = name;
      volunteerUser.passwordHash = await User.hashPassword(password);
      volunteerUser.refreshTokenHash = null;
      await volunteerUser.save(session ? { session } : undefined);
    }

    const [createdAssignment] = await VolunteerAssignment.create(
      [
        {
          volunteerId: volunteerUser._id,
          eventId: req.event._id,
          organizationId: req.event.organizationId,
          assignedGates: assignedGates || [],
          permissions: {
            canScan: permissions?.canScan ?? true,
            canManualLookup: permissions?.canManualLookup ?? true,
            canSyncOffline: permissions?.canSyncOffline ?? true,
          },
          isActive: true,
        },
      ],
      session ? { session } : undefined
    );

    return createdAssignment;
  });

  await assignment.populate('volunteerId', 'name email role isActive');
  await assignment.populate('eventId', 'name');
  await assignment.populate('assignedGates', 'name location status');

  res.status(201).json({
    success: true,
    data: {
      assignment,
      accountCreated: !existingUser,
      existingAccountReused: Boolean(existingUser),
      passwordUpdated: shouldUpdateExistingPassword,
    },
  });
});

export const updateVolunteerPassword = asyncHandler(async (req, res) => {
  const assignment = await VolunteerAssignment.findOne({
    _id: req.params.assignmentId,
    eventId: req.event._id,
  });

  if (!assignment) {
    throw new AppError('Volunteer assignment not found for this event', 404, 'ASSIGNMENT_NOT_FOUND');
  }

  const otherOrgActiveCount = await VolunteerAssignment.countDocuments({
    volunteerId: assignment.volunteerId,
    organizationId: { $ne: req.event.organizationId },
    isActive: true,
  });

  if (otherOrgActiveCount > 0) {
    throw new AppError(
      'Cannot reset password because this volunteer account is actively assigned to another organization',
      403,
      'CROSS_ORG_PASSWORD_LOCKED'
    );
  }

  const volunteerUser = await User.findById(assignment.volunteerId).select('+passwordHash +refreshTokenHash');
  if (!volunteerUser || volunteerUser.role !== 'volunteer') {
    throw new AppError('Volunteer user account not found', 404, 'USER_NOT_FOUND');
  }

  const now = new Date();
  volunteerUser.passwordHash = await User.hashPassword(req.body.password);
  volunteerUser.refreshTokenHash = null;
  volunteerUser.mustChangePassword = true;
  volunteerUser.lastPasswordResetAt = now;
  await volunteerUser.save();

  await VolunteerResetRequest.updateMany(
    {
      volunteerId: volunteerUser._id,
      organizationId: req.event.organizationId,
      status: 'pending',
    },
    {
      $set: {
        status: 'resolved',
        resolvedAt: now,
        resolvedBy: req.user._id,
      },
    }
  );

  await assignment.populate('volunteerId', 'name email role isActive accountStatus mustChangePassword lastPasswordResetAt');
  await assignment.populate('eventId', 'name');
  await assignment.populate('assignedGates', 'name location status');

  emitToEvent(req.event._id, 'volunteer:activity', {
    volunteerId: volunteerUser._id,
    passwordResetResolved: true,
  });

  res.json({
    success: true,
    message: 'Volunteer login password updated successfully',
    data: {
      assignment,
      resetAt: now.toISOString(),
      mustChangePassword: true,
    },
  });
});

export const updateVolunteerAssignment = asyncHandler(async (req, res) => {
  const assignment = await VolunteerAssignment.findOne({
    _id: req.params.assignmentId,
    eventId: req.event._id,
  });

  if (!assignment) {
    throw new AppError('Volunteer assignment not found for this event', 404, 'ASSIGNMENT_NOT_FOUND');
  }

  const { assignedGates, permissions, isActive } = req.body;

  if (assignedGates !== undefined) {
    if (assignedGates.length > 0) {
      const validCount = await Gate.countDocuments({
        _id: { $in: assignedGates },
        eventId: req.event._id,
      });
      if (validCount !== assignedGates.length) {
        throw new AppError('One or more gates do not belong to this event', 400, 'INVALID_GATES');
      }
    }
    assignment.assignedGates = assignedGates;
  }

  if (permissions !== undefined) {
    assignment.permissions = { ...assignment.permissions, ...permissions };
  }

  if (isActive !== undefined) {
    assignment.isActive = isActive;
  }

  await assignment.save();
  await assignment.populate('volunteerId', 'name email role isActive');
  await assignment.populate('eventId', 'name');
  await assignment.populate('assignedGates', 'name location status');

  res.json({
    success: true,
    data: { assignment },
  });
});

export const removeVolunteerAssignment = asyncHandler(async (req, res) => {
  const assignment = await VolunteerAssignment.findOne({
    _id: req.params.assignmentId,
    eventId: req.event._id,
  });

  if (!assignment) {
    throw new AppError('Volunteer assignment not found for this event', 404, 'ASSIGNMENT_NOT_FOUND');
  }

  await assignment.deleteOne();
  res.json({
    success: true,
    message: 'Volunteer assignment removed from this event',
  });
});
