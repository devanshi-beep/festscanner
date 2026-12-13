import { z } from 'zod';

const objectIdString = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid ID format');

export const createGateSchema = {
  params: z.object({ eventId: objectIdString }),
  body: z.object({
    name: z.string().trim().min(2).max(80),
    location: z.string().trim().max(140).optional().default(''),
    status: z.enum(['open', 'paused', 'closed']).optional().default('open'),
  }),
};

export const updateGateSchema = {
  params: z.object({ eventId: objectIdString, gateId: objectIdString }),
  body: z.object({
    name: z.string().trim().min(2).max(80).optional(),
    location: z.string().trim().max(140).optional(),
    status: z.enum(['open', 'paused', 'closed']).optional(),
  }),
};

export const assignVolunteerSchema = {
  params: z.object({ eventId: objectIdString }),
  body: z.object({
    name: z.string().trim().min(2, 'Volunteer name must be at least 2 characters').max(100),
    email: z.string().trim().email('Valid email address is required').toLowerCase(),
    password: z
      .union([
        z.string().min(8, 'Password must be at least 8 characters').max(128),
        z.literal(''),
      ])
      .optional(),
    onExistingVolunteer: z.enum(['keep', 'update', 'prompt']).optional().default('keep'),
    assignedGates: z.array(objectIdString).optional().default([]),
    permissions: z
      .object({
        canScan: z.boolean().optional(),
        canManualLookup: z.boolean().optional(),
        canSyncOffline: z.boolean().optional(),
      })
      .optional(),
  }),
};

export const updateVolunteerPasswordSchema = {
  params: z.object({ eventId: objectIdString, assignmentId: objectIdString }),
  body: z
    .object({
      password: z
        .string()
        .min(8, 'Password must be at least 8 characters')
        .max(128)
        .refine((val) => /[A-Za-z]/.test(val) && /[\d\W_]/.test(val), {
          message: 'Password must include at least one letter and one number or symbol',
        }),
      confirmPassword: z.string().optional(),
    })
    .refine(
      (data) => data.confirmPassword === undefined || data.password === data.confirmPassword,
      {
        message: 'Passwords do not match',
        path: ['confirmPassword'],
      }
    ),
};

export const volunteerAssignmentParamSchema = {
  params: z.object({ eventId: objectIdString, assignmentId: objectIdString }),
};

export const updateVolunteerAssignmentSchema = {
  params: z.object({ eventId: objectIdString, assignmentId: objectIdString }),
  body: z.object({
    assignedGates: z.array(objectIdString).optional(),
    permissions: z
      .object({
        canScan: z.boolean().optional(),
        canManualLookup: z.boolean().optional(),
        canSyncOffline: z.boolean().optional(),
      })
      .optional(),
    isActive: z.boolean().optional(),
  }),
};

export const scanTicketSchema = {
  body: z.object({
    eventId: objectIdString,
    gateId: objectIdString.optional().nullable(),
    qrToken: z.string().trim().max(2048).optional(),
    ticketId: z.string().trim().max(64).optional(),
    clientScanId: z.string().trim().max(100).optional(),
    deviceId: z.string().trim().max(100).optional().default('web-scanner'),
  }),
};

export const syncBatchSchema = {
  body: z.object({
    eventId: objectIdString,
    deviceId: z.string().trim().min(1).max(100),
    batchId: z.string().trim().max(100).optional(),
    records: z
      .array(
        z.object({
          clientScanId: z.string().trim().min(4).max(100),
          ticketId: z.string().trim().max(64).optional(),
          qrToken: z.string().trim().max(2048).optional(),
          gateId: objectIdString.optional().nullable(),
          scannedAt: z.coerce.date().optional(),
        })
      )
      .min(1)
      .max(200),
  }),
};

export const resolveConflictSchema = {
  params: z.object({
    eventId: objectIdString,
    batchId: objectIdString,
    conflictId: objectIdString,
  }),
  body: z.object({
    resolutionNote: z.string().trim().min(2).max(500),
  }),
};
