import { Router } from 'express';
import {
  downloadTicketPdf,
  getMyTickets,
  getTicketById,
  revokeTicket,
} from '../controllers/registrationController.js';
import { requireAuth } from '../middleware/auth.js';
import { requireRole } from '../middleware/rbac.js';
import { validate } from '../middleware/validate.js';
import { ticketIdParamSchema } from '../validators/registrationValidators.js';

const router = Router();

router.use(requireAuth);

router.get('/my', getMyTickets);
router.get('/:id', validate(ticketIdParamSchema), getTicketById);
router.get('/:id/pdf', validate(ticketIdParamSchema), downloadTicketPdf);
router.patch(
  '/:id/revoke',
  requireRole('organizer', 'admin'),
  validate(ticketIdParamSchema),
  revokeTicket
);

export default router;
