import { z } from 'zod';

const objectIdString = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid ID format');

const customFieldSchema = z.object({
  key: z.string().trim().min(1).max(40),
  label: z.string().trim().min(1).max(80),
  type: z.enum(['text', 'number', 'email', 'phone', 'select']).default('text'),
  required: z.boolean().default(false),
  placeholder: z.string().trim().max(120).optional().default(''),
  options: z.array(z.string().trim().max(80)).optional().default([]),
});

const registrationSettingsSchema = z
  .object({
    preventDuplicateEmail: z.boolean().optional(),
    registrationOpen: z.boolean().optional(),
  })
  .optional();

const ticketBrandingSchema = z
  .object({
    logo: z.string().trim().max(500).optional(),
    accentColor: z
      .string()
      .trim()
      .regex(/^#[0-9a-fA-F]{6}$/, 'Accent color must be a 6-digit hex code')
      .optional(),
  })
  .optional();

const ticketConfigSchema = z
  .object({
    entryInstructions: z.string().trim().max(400).optional(),
    expireAtEventEnd: z.boolean().optional(),
  })
  .optional();

const categorySchema = z.string().trim().max(80);

export const createEventSchema = {
  body: z.object({
    organizationId: objectIdString,
    name: z.string().trim().min(3).max(160),
    organizerName: z.string().trim().max(140).optional().default(''),
    category: categorySchema.optional().default(''),
    description: z.string().trim().max(2000).optional().default(''),
    banner: z.string().trim().max(500).optional().default(''),
    venue: z.string().trim().min(2).max(200),
    startTime: z.coerce.date(),
    endTime: z.coerce.date(),
    registrationStart: z.coerce.date().optional(),
    registrationEnd: z.coerce.date(),
    capacity: z.coerce.number().int().min(1).max(1000000),
    customFields: z.array(customFieldSchema).max(20).optional().default([]),
    registrationSettings: registrationSettingsSchema,
    ticketBranding: ticketBrandingSchema,
    ticketConfig: ticketConfigSchema,
    offlinePolicy: z.enum(['strict', 'provisional']).optional().default('provisional'),
    gates: z.array(z.string().trim().min(2).max(80)).max(20).optional(),
    status: z.enum(['draft', 'published', 'ongoing']).optional().default('published'),
  }),
};

export const updateEventSchema = {
  params: z.object({ eventId: objectIdString }),
  body: z.object({
    name: z.string().trim().min(3).max(160).optional(),
    organizerName: z.string().trim().max(140).optional(),
    category: categorySchema.optional(),
    description: z.string().trim().max(2000).optional(),
    banner: z.string().trim().max(500).optional(),
    venue: z.string().trim().min(2).max(200).optional(),
    startTime: z.coerce.date().optional(),
    endTime: z.coerce.date().optional(),
    registrationStart: z.coerce.date().optional(),
    registrationEnd: z.coerce.date().optional(),
    capacity: z.coerce.number().int().min(1).max(1000000).optional(),
    customFields: z.array(customFieldSchema).max(20).optional(),
    registrationSettings: registrationSettingsSchema,
    ticketBranding: ticketBrandingSchema,
    ticketConfig: ticketConfigSchema,
    offlinePolicy: z.enum(['strict', 'provisional']).optional(),
    status: z.enum(['draft', 'published', 'ongoing', 'completed', 'cancelled', 'archived']).optional(),
  }),
};

export const eventIdParamSchema = {
  params: z.object({ eventId: objectIdString }),
};

export const publicEventParamSchema = {
  params: z.object({
    eventIdOrSlug: z.string().trim().min(2).max(120),
  }),
};

export const searchPublicEventsSchema = {
  query: z.object({
    q: z.string().trim().max(120).optional().default(''),
    page: z.coerce.number().int().min(1).max(100).optional().default(1),
    limit: z.coerce.number().int().min(1).max(20).optional().default(12),
  }),
};
