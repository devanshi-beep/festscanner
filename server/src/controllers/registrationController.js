import { Event } from '../models/Event.js';
import { Organization } from '../models/Organization.js';
import { Registration } from '../models/Registration.js';
import { Ticket } from '../models/Ticket.js';
import { User } from '../models/User.js';
import { isUserOrgMember } from '../middleware/tenantAuth.js';
import { sendRegistrationConfirmationEmail } from '../services/emailService.js';
import { emitToEvent } from '../services/socketService.js';
import { generateTicketPdfBuffer } from '../services/pdfService.js';
import {
  createSignedTicketCrypto,
  formatQrToken,
  generateRegistrationCode,
  generateTicketCode,
} from '../services/qrService.js';
import { AppError } from '../utils/AppError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { runWithTransaction } from '../utils/transaction.js';
import { issueSessionTokens } from './authController.js';

export const registerForEvent = asyncHandler(async (req, res) => {
  const { eventId } = req.params;
  const { name, email, externalId, department, year, phone, password, customResponses } = req.body;

  const event = await Event.findById(eventId);
  if (!event || !['published', 'ongoing'].includes(event.status)) {
    throw new AppError('Event is not open for registration', 404, 'EVENT_NOT_OPEN');
  }

  if (event.registrationSettings?.registrationOpen === false) {
    throw new AppError('Registration for this event is currently paused', 400, 'REGISTRATION_PAUSED');
  }

  const now = new Date();
  if (event.registrationStart && now < event.registrationStart) {
    throw new AppError('Registration has not opened yet', 400, 'REGISTRATION_NOT_STARTED');
  }
  if (event.registrationEnd && now > event.registrationEnd) {
    throw new AppError('Registration window has closed', 400, 'REGISTRATION_CLOSED');
  }

  // Validate required custom fields configured on the event
  const normalizedCustomResponses = { ...(customResponses || {}) };
  let resolvedPhone = phone ? String(phone).trim() : '';

  for (const field of event.customFields || []) {
    const normLabel = String(field.label || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z]+/g, ' ')
      .trim();
    const isRedundantName = [
      'name',
      'full name',
      'attendee name',
      'your name',
      'student name',
      'participant name',
    ].includes(normLabel);

    if (isRedundantName && !normalizedCustomResponses[field.key]) {
      normalizedCustomResponses[field.key] = name;
    }
    if (
      !resolvedPhone &&
      (field.type === 'phone' || normLabel.includes('phone')) &&
      normalizedCustomResponses[field.key]
    ) {
      resolvedPhone = String(normalizedCustomResponses[field.key]).trim();
    }

    if (field.required) {
      const val = normalizedCustomResponses[field.key];
      if (val === undefined || val === null || String(val).trim() === '') {
        throw new AppError(
          `Custom field "${field.label}" is required`,
          400,
          'MISSING_CUSTOM_FIELD'
        );
      }
    }
  }

  const preventDup = event.registrationSettings?.preventDuplicateEmail !== false;
  if (preventDup) {
    const existingReg = await Registration.findOne({
      eventId: event._id,
      'attendee.email': email,
    });
    if (existingReg) {
      throw new AppError(
        'This email is already registered for the event',
        409,
        'DUPLICATE_REGISTRATION'
      );
    }
  }

  const isAttendeeSession = req.user && ['attendee', 'student'].includes(req.user.role);
  let linkedUser = isAttendeeSession && req.user.email === email ? req.user : null;
  let sessionTokens = null;

  if (!linkedUser && password) {
    const existingAccount = await User.findOne({ email });
    if (existingAccount) {
      throw new AppError(
        'An account with this email already exists. Please sign in first.',
        409,
        'EMAIL_EXISTS'
      );
    }
    const passwordHash = await User.hashPassword(password);
    linkedUser = await User.create({
      name,
      email,
      passwordHash,
      role: 'attendee',
      studentId: externalId ? externalId.toUpperCase() : undefined,
      department,
      year,
      phone,
    });
  }

  // Atomically reserve 1 seat within capacity
  const reservedEvent = await Event.findOneAndUpdate(
    {
      _id: event._id,
      status: { $in: ['published', 'ongoing'] },
      $expr: { $lt: ['$registeredCount', '$capacity'] },
    },
    { $inc: { registeredCount: 1 } },
    { new: true }
  );

  if (!reservedEvent) {
    throw new AppError('Event capacity has been reached', 409, 'EVENT_FULL');
  }

  let created;
  try {
    created = await runWithTransaction(async (session) => {
      const registrationCode = generateRegistrationCode();
      const ticketCode = generateTicketCode();

      const [registration] = await Registration.create(
        [
          {
            registrationId: registrationCode,
            eventId: event._id,
            organizationId: event.organizationId,
            userId: linkedUser?._id || null,
            enforceUniqueEmail: preventDup,
            attendee: {
              name,
              email,
              externalId: externalId ? externalId.toUpperCase() : '',
              department,
              year,
              phone: resolvedPhone,
              customResponses: normalizedCustomResponses,
            },
            status: 'confirmed',
          },
        ],
        session ? { session } : undefined
      );

      const cryptoData = createSignedTicketCrypto({
        ticketId: ticketCode,
        eventId: event._id,
        expiresAt: event.endTime,
      });

      const [ticket] = await Ticket.create(
        [
          {
            ticketId: ticketCode,
            registrationId: registration._id,
            eventId: event._id,
            organizationId: event.organizationId,
            userId: linkedUser?._id || null,
            crypto: cryptoData,
            status: 'valid',
            expiresAt: event.endTime,
          },
        ],
        session ? { session } : undefined
      );

      return { registration, ticket };
    });
  } catch (err) {
    await Event.findByIdAndUpdate(event._id, { $inc: { registeredCount: -1 } });
    throw err;
  }

  // Strictly AFTER DB persistence succeeds: issue session & send confirmation email
  if (linkedUser && !isAttendeeSession) {
    sessionTokens = await issueSessionTokens(linkedUser, res);
  }

  const emailNotification = await sendRegistrationConfirmationEmail({
    registration: created.registration,
    ticket: created.ticket,
    event,
  });

  emitToEvent(event._id, 'registration:created', {
    registrationId: created.registration.registrationId,
    ticketId: created.ticket.ticketId,
    registeredCount: reservedEvent.registeredCount,
  });

  res.status(201).json({
    success: true,
    data: {
      registration: created.registration,
      ticket: {
        ...created.ticket.toObject(),
        qrToken: formatQrToken(created.ticket.crypto),
      },
      emailNotification,
      ...(sessionTokens ? { session: sessionTokens } : {}),
    },
  });
});

export const getMyRegistrations = asyncHandler(async (req, res) => {
  const registrations = await Registration.find({
    $or: [{ userId: req.user._id }, { 'attendee.email': req.user.email }],
  })
    .populate('eventId', 'name slug category banner venue startTime endTime ticketBranding status')
    .sort({ registeredAt: -1 });

  res.json({
    success: true,
    data: { registrations },
  });
});

export const getMyTickets = asyncHandler(async (req, res) => {
  const myRegs = await Registration.find({
    $or: [{ userId: req.user._id }, { 'attendee.email': req.user.email }],
  }).select('_id');

  const regIds = myRegs.map((r) => r._id);

  const tickets = await Ticket.find({
    $or: [{ userId: req.user._id }, { registrationId: { $in: regIds } }],
  })
    .populate(
      'eventId',
      'name slug category banner venue startTime endTime ticketBranding ticketConfig status'
    )
    .populate('registrationId', 'registrationId attendee registeredAt status')
    .populate('checkedInGateId', 'name location')
    .sort({ createdAt: -1 });

  const formatted = tickets.map((t) => ({
    ...t.toObject(),
    qrToken: formatQrToken(t.crypto),
  }));

  res.json({
    success: true,
    data: { tickets: formatted },
  });
});

async function loadAuthorizedTicket(ticketId, user) {
  const ticket = await Ticket.findById(ticketId)
    .populate(
      'eventId',
      'name slug category banner venue startTime endTime ticketBranding ticketConfig status organizationId'
    )
    .populate('registrationId', 'registrationId attendee registeredAt status')
    .populate('checkedInGateId', 'name location');

  if (!ticket) {
    throw new AppError('Ticket not found', 404, 'TICKET_NOT_FOUND');
  }

  let authorized =
    (ticket.userId && String(ticket.userId) === String(user._id)) ||
    ticket.registrationId?.attendee?.email === user.email;

  if (!authorized && ['organizer', 'admin'].includes(user.role)) {
    const org = await Organization.findById(ticket.organizationId);
    authorized = Boolean(org && isUserOrgMember(org, user._id));
  }

  if (!authorized) {
    throw new AppError('You do not have permission to access this ticket', 403, 'TICKET_FORBIDDEN');
  }

  return ticket;
}

export const getTicketById = asyncHandler(async (req, res) => {
  const ticket = await loadAuthorizedTicket(req.params.id, req.user);

  res.json({
    success: true,
    data: {
      ticket: {
        ...ticket.toObject(),
        qrToken: formatQrToken(ticket.crypto),
      },
    },
  });
});

export const downloadTicketPdf = asyncHandler(async (req, res) => {
  const ticket = await loadAuthorizedTicket(req.params.id, req.user);
  const pdfBuffer = await generateTicketPdfBuffer({
    ticket,
    registration: ticket.registrationId,
    event: ticket.eventId,
  });

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${ticket.ticketId}.pdf"`);
  res.send(pdfBuffer);
});

export const revokeTicket = asyncHandler(async (req, res) => {
  const ticket = await Ticket.findById(req.params.id);
  if (!ticket) {
    throw new AppError('Ticket not found', 404, 'TICKET_NOT_FOUND');
  }

  const org = await Organization.findById(ticket.organizationId);
  if (
    !['organizer', 'admin'].includes(req.user.role) ||
    !org ||
    !isUserOrgMember(org, req.user._id)
  ) {
    throw new AppError('You do not have permission to revoke this ticket', 403, 'TICKET_FORBIDDEN');
  }

  ticket.status = 'revoked';
  await ticket.save();

  res.json({
    success: true,
    data: { ticket },
  });
});

export const listEventRegistrations = asyncHandler(async (req, res) => {
  const { q, status, page, limit } = req.query;

  const regFilter = { eventId: req.event._id };
  if (q) {
    const regex = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    regFilter.$or = [
      { registrationId: regex },
      { 'attendee.name': regex },
      { 'attendee.email': regex },
      { 'attendee.externalId': regex },
    ];
  }

  const registrations = await Registration.find(regFilter)
    .sort({ registeredAt: -1 })
    .skip((page - 1) * limit)
    .limit(limit)
    .lean();

  const regIds = registrations.map((r) => r._id);
  const ticketFilter = { eventId: req.event._id, registrationId: { $in: regIds } };
  if (status && status !== 'all') {
    ticketFilter.status = status;
  }

  const tickets = await Ticket.find(ticketFilter)
    .select('registrationId ticketId status checkedInAt checkedInGateId')
    .lean();

  const ticketMap = new Map(tickets.map((t) => [String(t.registrationId), t]));

  const rows = registrations
    .map((reg) => ({
      ...reg,
      ticket: ticketMap.get(String(reg._id)) || null,
    }))
    .filter((row) => status === 'all' || row.ticket !== null);

  const total = await Registration.countDocuments(regFilter);

  res.json({
    success: true,
    data: {
      registrations: rows,
      pagination: { page, limit, total },
    },
  });
});
