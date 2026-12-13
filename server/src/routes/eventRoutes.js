import { Router } from 'express';
import {
  exportEventReport,
  getEventAnalytics,
  listEventConflicts,
  resolveEventConflict,
} from '../controllers/analyticsController.js';
import {
  createEvent,
  getManagedEvent,
  getOrganizerOverview,
  getPublicEvent,
  listOrganizerEvents,
  listPublicEvents,
  searchPublicEvents,
  updateEvent,
} from '../controllers/eventController.js';
import {
  createEventGate,
  listEventGates,
  updateEventGate,
} from '../controllers/gateController.js';
import { listEventRegistrations } from '../controllers/registrationController.js';
import {
  assignEventVolunteer,
  listEventVolunteers,
  listVolunteerScanHistory,
  removeVolunteerAssignment,
  updateVolunteerAssignment,
  updateVolunteerPassword,
} from '../controllers/volunteerController.js';
import { requireAuth } from '../middleware/auth.js';
import { requireRole } from '../middleware/rbac.js';
import {
  requireEventManager,
  requireOrgMember,
  requireScannerAccess,
} from '../middleware/tenantAuth.js';
import { validate } from '../middleware/validate.js';
import {
  createEventSchema,
  eventIdParamSchema,
  publicEventParamSchema,
  searchPublicEventsSchema,
  updateEventSchema,
} from '../validators/eventValidators.js';
import {
  assignVolunteerSchema,
  createGateSchema,
  resolveConflictSchema,
  updateGateSchema,
  updateVolunteerAssignmentSchema,
  updateVolunteerPasswordSchema,
  volunteerAssignmentParamSchema,
} from '../validators/operationsValidators.js';
import { listEventRegistrationsSchema } from '../validators/registrationValidators.js';

const router = Router();

// Public event search, listing & shareable slug/ID lookup (published/ongoing only)
router.get('/public/search', validate(searchPublicEventsSchema), searchPublicEvents);
router.get('/public', listPublicEvents);
router.get('/public/:eventIdOrSlug', validate(publicEventParamSchema), getPublicEvent);

// Authenticated organizer/admin event management
router.get('/my', requireAuth, requireRole('organizer', 'admin'), listOrganizerEvents);
router.get('/overview', requireAuth, requireRole('organizer', 'admin'), getOrganizerOverview);
router.post(
  '/',
  requireAuth,
  requireRole('organizer', 'admin'),
  validate(createEventSchema),
  requireOrgMember,
  createEvent
);
router.get(
  '/:eventId',
  requireAuth,
  requireRole('organizer', 'admin'),
  validate(eventIdParamSchema),
  requireEventManager,
  getManagedEvent
);
router.patch(
  '/:eventId',
  requireAuth,
  requireRole('organizer', 'admin'),
  validate(updateEventSchema),
  requireEventManager,
  updateEvent
);

// Gates (list accessible to assigned volunteers too; create/edit restricted to event managers)
router.get(
  '/:eventId/gates',
  requireAuth,
  validate(eventIdParamSchema),
  requireScannerAccess,
  listEventGates
);
router.post(
  '/:eventId/gates',
  requireAuth,
  requireRole('organizer', 'admin'),
  validate(createGateSchema),
  requireEventManager,
  createEventGate
);
router.patch(
  '/:eventId/gates/:gateId',
  requireAuth,
  requireRole('organizer', 'admin'),
  validate(updateGateSchema),
  requireEventManager,
  updateEventGate
);

// Volunteer Assignments
router.get(
  '/:eventId/volunteers',
  requireAuth,
  requireRole('organizer', 'admin'),
  validate(eventIdParamSchema),
  requireEventManager,
  listEventVolunteers
);
router.post(
  '/:eventId/volunteers',
  requireAuth,
  requireRole('organizer', 'admin'),
  validate(assignVolunteerSchema),
  requireEventManager,
  assignEventVolunteer
);
router.patch(
  '/:eventId/volunteers/:assignmentId',
  requireAuth,
  requireRole('organizer', 'admin'),
  validate(updateVolunteerAssignmentSchema),
  requireEventManager,
  updateVolunteerAssignment
);
router.patch(
  '/:eventId/volunteers/:assignmentId/password',
  requireAuth,
  requireRole('organizer', 'admin'),
  validate(updateVolunteerPasswordSchema),
  requireEventManager,
  updateVolunteerPassword
);
router.delete(
  '/:eventId/volunteers/:assignmentId',
  requireAuth,
  requireRole('organizer', 'admin'),
  validate(volunteerAssignmentParamSchema),
  requireEventManager,
  removeVolunteerAssignment
);
router.get(
  '/:eventId/volunteers/:assignmentId/scans',
  requireAuth,
  requireRole('organizer', 'admin'),
  validate(volunteerAssignmentParamSchema),
  requireEventManager,
  listVolunteerScanHistory
);

// Registrations, Analytics, Conflicts & Reports (strictly org-isolated)
router.get(
  '/:eventId/registrations',
  requireAuth,
  requireRole('organizer', 'admin'),
  validate(listEventRegistrationsSchema),
  requireEventManager,
  listEventRegistrations
);
router.get(
  '/:eventId/analytics',
  requireAuth,
  requireRole('organizer', 'admin'),
  validate(eventIdParamSchema),
  requireEventManager,
  getEventAnalytics
);
router.get(
  '/:eventId/conflicts',
  requireAuth,
  requireRole('organizer', 'admin'),
  validate(eventIdParamSchema),
  requireEventManager,
  listEventConflicts
);
router.patch(
  '/:eventId/conflicts/:batchId/:conflictId/resolve',
  requireAuth,
  requireRole('organizer', 'admin'),
  validate(resolveConflictSchema),
  requireEventManager,
  resolveEventConflict
);
router.get(
  '/:eventId/reports/export',
  requireAuth,
  requireRole('organizer', 'admin'),
  validate(eventIdParamSchema),
  requireEventManager,
  exportEventReport
);

export default router;
