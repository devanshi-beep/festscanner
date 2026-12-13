import { Event } from '../models/Event.js';
import { Organization } from '../models/Organization.js';
import { VolunteerAssignment } from '../models/VolunteerAssignment.js';
import { AppError } from '../utils/AppError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export function isUserOrgMember(org, userId) {
  const uid = String(userId);
  if (String(org.ownerId) === uid) return true;
  return Array.isArray(org.members) && org.members.some((m) => String(m.userId) === uid);
}

/**
 * Ensures the authenticated organizer/admin belongs to the target Organization.
 */
export const requireOrgMember = asyncHandler(async (req, _res, next) => {
  const orgId = req.params?.orgId || req.body?.organizationId || req.query?.organizationId;
  if (!orgId) {
    throw new AppError('Organization ID is required', 400, 'ORG_ID_REQUIRED');
  }

  const org = await Organization.findById(orgId);
  if (!org || !org.isActive) {
    throw new AppError('Organization not found', 404, 'ORG_NOT_FOUND');
  }

  if (!['organizer', 'admin'].includes(req.user.role) || !isUserOrgMember(org, req.user._id)) {
    throw new AppError('You are not authorized to access this organization', 403, 'ORG_FORBIDDEN');
  }

  req.organization = org;
  next();
});

/**
 * Ensures the authenticated organizer/admin owns or manages the target Event's Organization.
 */
export const requireEventManager = asyncHandler(async (req, _res, next) => {
  const eventId = req.params?.eventId || req.params?.id || req.body?.eventId;
  if (!eventId) {
    throw new AppError('Event ID is required', 400, 'EVENT_ID_REQUIRED');
  }

  const event = await Event.findById(eventId);
  if (!event) {
    throw new AppError('Event not found', 404, 'EVENT_NOT_FOUND');
  }

  const org = await Organization.findById(event.organizationId);
  if (!org || !org.isActive) {
    throw new AppError('Parent organization not found', 404, 'ORG_NOT_FOUND');
  }

  if (!['organizer', 'admin'].includes(req.user.role) || !isUserOrgMember(org, req.user._id)) {
    throw new AppError('You do not have permission to manage this event', 403, 'EVENT_FORBIDDEN');
  }

  req.event = event;
  req.organization = org;
  next();
});

/**
 * Allows either an authorized Organizer/Admin of the event OR an active Volunteer
 * explicitly assigned to this Event (and assigned Gate, when gateId is specified).
 */
export const requireScannerAccess = asyncHandler(async (req, _res, next) => {
  const eventId = req.params?.eventId || req.body?.eventId || req.query?.eventId;
  if (!eventId) {
    throw new AppError('Event ID is required', 400, 'EVENT_ID_REQUIRED');
  }

  const event = await Event.findById(eventId);
  if (!event) {
    throw new AppError('Event not found', 404, 'EVENT_NOT_FOUND');
  }

  if (['organizer', 'admin'].includes(req.user.role)) {
    const org = await Organization.findById(event.organizationId);
    if (!org || !isUserOrgMember(org, req.user._id)) {
      throw new AppError('You are not authorized to access this event', 403, 'EVENT_FORBIDDEN');
    }
    req.event = event;
    req.organization = org;
    return next();
  }

  if (req.user.role === 'volunteer') {
    const assignment = await VolunteerAssignment.findOne({
      volunteerId: req.user._id,
      eventId: event._id,
      isActive: true,
    });

    if (!assignment) {
      throw new AppError(
        'Volunteer is not assigned to this event',
        403,
        'VOLUNTEER_EVENT_FORBIDDEN'
      );
    }

    const requestedGateId = req.body?.gateId || req.query?.gateId;
    if (
      requestedGateId &&
      assignment.assignedGates.length > 0 &&
      !assignment.assignedGates.some((g) => String(g) === String(requestedGateId))
    ) {
      throw new AppError(
        'Volunteer is not assigned to the selected gate',
        403,
        'VOLUNTEER_GATE_FORBIDDEN'
      );
    }

    if (req.path === '/scan') {
      if (assignment.permissions && assignment.permissions.canScan === false) {
        throw new AppError(
          'Volunteer scanning permission is disabled for this event',
          403,
          'VOLUNTEER_SCAN_FORBIDDEN'
        );
      }
      if (
        !req.body.qrToken &&
        req.body.ticketId &&
        assignment.permissions &&
        assignment.permissions.canManualLookup === false
      ) {
        throw new AppError(
          'Manual ticket ID lookup is disabled for this volunteer',
          403,
          'VOLUNTEER_MANUAL_LOOKUP_FORBIDDEN'
        );
      }
    }

    if (
      (req.path === '/sync' || req.path.startsWith('/offline-bundle')) &&
      assignment.permissions &&
      assignment.permissions.canSyncOffline === false
    ) {
      throw new AppError(
        'Offline sync permission is disabled for this volunteer',
        403,
        'VOLUNTEER_OFFLINE_FORBIDDEN'
      );
    }

    req.event = event;
    req.volunteerAssignment = assignment;
    return next();
  }

  throw new AppError('Insufficient role permissions for gate verification', 403, 'FORBIDDEN');
});
