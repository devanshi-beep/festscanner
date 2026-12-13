import { z } from 'zod';

const objectIdString = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid ID format');

export const createOrgSchema = {
  body: z.object({
    name: z.string().trim().min(2).max(120),
    description: z.string().trim().max(500).optional().default(''),
    settings: z
      .object({
        timezone: z.string().trim().max(60).optional(),
        allowPublicRegistration: z.boolean().optional(),
      })
      .optional(),
  }),
};

export const updateOrgSchema = {
  params: z.object({ orgId: objectIdString }),
  body: z.object({
    name: z.string().trim().min(2).max(120).optional(),
    description: z.string().trim().max(500).optional(),
    settings: z
      .object({
        timezone: z.string().trim().max(60).optional(),
        allowPublicRegistration: z.boolean().optional(),
      })
      .optional(),
  }),
};

export const addOrgMemberSchema = {
  params: z.object({ orgId: objectIdString }),
  body: z.object({
    email: z.string().trim().email().toLowerCase(),
    role: z.enum(['admin', 'staff']).default('admin'),
  }),
};
