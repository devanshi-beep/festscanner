import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { Event } from '../models/Event.js';
import { Gate } from '../models/Gate.js';
import { Organization } from '../models/Organization.js';
import { SyncBatch } from '../models/SyncBatch.js';
import { AppError } from '../utils/AppError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { runWithTransaction } from '../utils/transaction.js';

function makeEventSlug(name) {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 50);
  return `${base || 'event'}-${crypto.randomBytes(2).toString('hex')}`;
}

function computeRegistrationState(event) {
  const now = new Date();
  if (event.registrationSettings?.registrationOpen === false) return 'paused';
  if (event.registrationStart && now < event.registrationStart) return 'upcoming';
  if (event.registrationEnd && now > event.registrationEnd) return 'closed';
  if (event.registeredCount >= event.capacity) return 'full';
  return 'open';
}

const PUBLIC_EVENT_SELECT =
  'name organizerName slug category description banner venue startTime endTime registrationStart registrationEnd capacity registeredCount customFields registrationSettings.registrationOpen ticketBranding ticketConfig status organizationId';

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildOpenRegistrationFilter(now = new Date()) {
  return {
    status: { $in: ['published', 'ongoing'] },
    'registrationSettings.registrationOpen': { $ne: false },
    $and: [
      {
        $or: [
          { registrationStart: { $exists: false } },
          { registrationStart: null },
          { registrationStart: { $lte: now } },
        ],
      },
      { registrationEnd: { $gt: now } },
      { $expr: { $lt: ['$registeredCount', '$capacity'] } },
    ],
  };
}

export const searchPublicEvents = asyncHandler(async (req, res) => {
  const normalizedQuery = String(req.query.q || '')
    .trim()
    .replace(/\s+/g, ' ');
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(20, Math.max(1, Number(req.query.limit) || 12));

  const now = new Date();
  const openFilter = buildOpenRegistrationFilter(now);

  if (!normalizedQuery) {
    const hasOpenEvents = Boolean(await Event.exists(openFilter));
    return res.json({
      success: true,
      data: {
        events: [],
        hasOpenEvents,
        pagination: { page, limit, total: 0, totalPages: 0 },
      },
    });
  }

  const pattern = normalizedQuery.split(' ').map(escapeRegex).join('\\s+');
  const filter = {
    ...openFilter,
    name: new RegExp(pattern, 'i'),
  };

  const [total, rawEvents] = await Promise.all([
    Event.countDocuments(filter),
    Event.find(filter)
      .populate('organizationId', 'name slug')
      .select(PUBLIC_EVENT_SELECT)
      .sort({ startTime: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
  ]);

  const events = rawEvents.map((evt) => ({
    ...evt,
    organizerName: evt.organizerName || evt.organizationId?.name || 'Event Organizer',
    remainingCapacity: Math.max(0, Number(evt.capacity || 0) - Number(evt.registeredCount || 0)),
  }));

  return res.json({
    success: true,
    data: {
      events,
      hasOpenEvents: total > 0 ? true : Boolean(await Event.exists(openFilter)),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    },
  });
});

export const listPublicEvents = asyncHandler(async (req, res) => {
  const filter = buildOpenRegistrationFilter(new Date());
  if (req.query.category) {
    filter.category = String(req.query.category).trim();
  }
  const normalizedQuery = String(req.query.q || '')
    .trim()
    .replace(/\s+/g, ' ');
  if (normalizedQuery) {
    filter.name = new RegExp(normalizedQuery.split(' ').map(escapeRegex).join('\\s+'), 'i');
  }

  const events = await Event.find(filter)
    .populate('organizationId', 'name slug')
    .select(PUBLIC_EVENT_SELECT)
    .sort({ startTime: 1 })
    .limit(20)
    .lean();

  res.json({
    success: true,
    data: {
      events: events.map((evt) => ({
        ...evt,
        organizerName: evt.organizerName || evt.organizationId?.name || 'Event Organizer',
      })),
    },
  });
});

export const getPublicEvent = asyncHandler(async (req, res) => {
  const { eventIdOrSlug } = req.params;
  const isObjectId = mongoose.Types.ObjectId.isValid(eventIdOrSlug);

  const query = {
    status: { $in: ['published', 'ongoing'] },
    ...(isObjectId ? { _id: eventIdOrSlug } : { slug: eventIdOrSlug.toLowerCase() }),
  };

  const event = await Event.findOne(query)
    .populate('organizationId', 'name slug')
    .select(PUBLIC_EVENT_SELECT)
    .lean();

  if (!event) {
    throw new AppError('Event not found or not open for registration', 404, 'EVENT_NOT_FOUND');
  }

  const gates = await Gate.find({ eventId: event._id, status: 'open' }).select('name location');

  res.json({
    success: true,
    data: {
      event: {
        ...event,
        organizerName: event.organizerName || event.organizationId?.name || 'Event Organizer',
      },
      gates,
      registrationState: computeRegistrationState(event),
    },
  });
});

export const listOrganizerEvents = asyncHandler(async (req, res) => {
  const orgs = await Organization.find({
    isActive: true,
    $or: [{ ownerId: req.user._id }, { 'members.userId': req.user._id }],
  }).select('_id');

  const orgIds = orgs.map((o) => o._id);
  const filter = { organizationId: { $in: orgIds } };
  if (req.query.organizationId) {
    const allowed = orgIds.some((id) => String(id) === String(req.query.organizationId));
    if (!allowed) {
      throw new AppError('Unauthorized organization filter', 403, 'ORG_FORBIDDEN');
    }
    filter.organizationId = req.query.organizationId;
  }

  const events = await Event.find(filter)
    .populate('organizationId', 'name slug')
    .sort({ startTime: -1 });

  res.json({
    success: true,
    data: { events },
  });
});

export const getOrganizerOverview = asyncHandler(async (req, res) => {
  const orgs = await Organization.find({
    isActive: true,
    $or: [{ ownerId: req.user._id }, { 'members.userId': req.user._id }],
  }).select('_id');

  const orgIds = orgs.map((o) => o._id);
  const events = await Event.find({ organizationId: { $in: orgIds } })
    .select('status startTime endTime registeredCount checkedInCount')
    .lean();

  const eventIds = events.map((e) => e._id);
  const now = Date.now();

  let upcomingEvents = 0;
  let activeEvents = 0;
  let completedEvents = 0;
  let totalRegistrations = 0;
  let confirmedCheckIns = 0;

  for (const evt of events) {
    totalRegistrations += evt.registeredCount || 0;
    confirmedCheckIns += evt.checkedInCount || 0;
    const startMs = new Date(evt.startTime).getTime();
    const endMs = new Date(evt.endTime).getTime();

    if (['completed', 'archived', 'cancelled'].includes(evt.status) || endMs < now) {
      completedEvents += 1;
    } else if (evt.status === 'ongoing' || (evt.status === 'published' && startMs <= now && endMs >= now)) {
      activeEvents += 1;
    } else if (evt.status === 'published' && startMs > now) {
      upcomingEvents += 1;
    }
  }

  const batchesWithConflicts = eventIds.length
    ? await SyncBatch.find({
        eventId: { $in: eventIds },
        'conflicts.resolved': false,
      })
        .select('conflicts.resolved')
        .lean()
    : [];

  let pendingOfflineSync = 0;
  for (const b of batchesWithConflicts) {
    pendingOfflineSync += (b.conflicts || []).filter((c) => !c.resolved).length;
  }

  res.json({
    success: true,
    data: {
      overview: {
        totalEvents: events.length,
        upcomingEvents,
        activeEvents,
        completedEvents,
        totalRegistrations,
        confirmedCheckIns,
        pendingOfflineSync,
      },
    },
  });
});

export const createEvent = asyncHandler(async (req, res) => {
  const {
    name,
    organizerName,
    category,
    description,
    banner,
    venue,
    startTime,
    endTime,
    registrationStart,
    registrationEnd,
    capacity,
    customFields,
    registrationSettings,
    ticketBranding,
    ticketConfig,
    offlinePolicy,
    gates,
    status,
  } = req.body;

  if (endTime <= startTime) {
    throw new AppError('Event end time must be after start time', 400, 'INVALID_EVENT_DATES');
  }

  const result = await runWithTransaction(async (session) => {
    const [event] = await Event.create(
      [
        {
          name,
          organizerName: (organizerName || '').trim() || req.organization.name,
          slug: makeEventSlug(name),
          category: (category || '').trim(),
          description,
          banner,
          organizationId: req.organization._id,
          createdBy: req.user._id,
          venue,
          startTime,
          endTime,
          registrationStart: registrationStart || new Date(),
          registrationEnd,
          capacity,
          customFields,
          registrationSettings: {
            preventDuplicateEmail: registrationSettings?.preventDuplicateEmail ?? true,
            registrationOpen: registrationSettings?.registrationOpen ?? true,
          },
          ticketBranding: {
            logo: ticketBranding?.logo || '',
            accentColor: ticketBranding?.accentColor || '#FF7043',
          },
          ticketConfig: {
            entryInstructions:
              ticketConfig?.entryInstructions ||
              'Present this QR ticket at your assigned entry gate along with valid ID.',
            expireAtEventEnd: ticketConfig?.expireAtEventEnd ?? true,
          },
          offlinePolicy: offlinePolicy || 'provisional',
          status,
        },
      ],
      session ? { session } : undefined
    );

    const gateNames = gates && gates.length > 0 ? gates : ['Main Entry'];
    const createdGates = await Gate.insertMany(
      gateNames.map((gateName) => ({
        name: gateName,
        location: venue,
        eventId: event._id,
        organizationId: req.organization._id,
        status: 'open',
      })),
      session ? { session } : undefined
    );

    return { event, gates: createdGates };
  });

  res.status(201).json({
    success: true,
    data: result,
  });
});

export const getManagedEvent = asyncHandler(async (req, res) => {
  const gates = await Gate.find({ eventId: req.event._id }).sort({ name: 1 });
  res.json({
    success: true,
    data: { event: req.event, gates },
  });
});

export const updateEvent = asyncHandler(async (req, res) => {
  const updatable = [
    'name',
    'organizerName',
    'category',
    'description',
    'banner',
    'venue',
    'startTime',
    'endTime',
    'registrationStart',
    'registrationEnd',
    'capacity',
    'customFields',
    'offlinePolicy',
    'status',
  ];

  for (const field of updatable) {
    if (req.body[field] !== undefined) {
      if (field === 'capacity' && req.body.capacity < req.event.registeredCount) {
        throw new AppError(
          'Capacity cannot be reduced below current registration count',
          400,
          'CAPACITY_BELOW_REGISTERED'
        );
      }
      req.event[field] = req.body[field];
    }
  }

  if (req.body.registrationSettings) {
    req.event.registrationSettings = {
      ...req.event.registrationSettings?.toObject?.(),
      ...req.body.registrationSettings,
    };
  }
  if (req.body.ticketBranding) {
    req.event.ticketBranding = {
      ...req.event.ticketBranding?.toObject?.(),
      ...req.body.ticketBranding,
    };
  }
  if (req.body.ticketConfig) {
    req.event.ticketConfig = {
      ...req.event.ticketConfig?.toObject?.(),
      ...req.body.ticketConfig,
    };
  }

  await req.event.save();
  res.json({
    success: true,
    data: { event: req.event },
  });
});
