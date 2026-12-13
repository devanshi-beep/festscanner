import { z } from 'zod';

const objectIdString = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid ID format');

export const publicRegisterEventSchema = {
  params: z.object({ eventId: objectIdString }),
  body: z.object({
    name: z.string().trim().min(2).max(120),
    email: z.string().trim().email().toLowerCase(),
    externalId: z.string().trim().max(50).optional().default(''),
    department: z.string().trim().max(100).optional().default(''),
    year: z.string().trim().max(40).optional().default(''),
    phone: z.string().trim().max(25).optional().default(''),
    password: z.string().min(8).max(128).optional(),
    customResponses: z.record(z.union([z.string(), z.number(), z.boolean()])).optional().default({}),
  }),
};

export const listEventRegistrationsSchema = {
  params: z.object({ eventId: objectIdString }),
  query: z.object({
    q: z.string().trim().max(100).optional(),
    status: z.enum(['all', 'valid', 'checked_in', 'revoked', 'expired']).optional().default('all'),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
  }),
};

export const ticketIdParamSchema = {
  params: z.object({ id: objectIdString }),
};
