import { Router } from 'express';
import {
  getMyRegistrations,
  registerForEvent,
} from '../controllers/registrationController.js';
import { optionalAuth, requireAuth } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { publicRegisterEventSchema } from '../validators/registrationValidators.js';

const router = Router();

router.post(
  '/events/:eventId',
  optionalAuth,
  validate(publicRegisterEventSchema),
  registerForEvent
);
router.get('/my', requireAuth, getMyRegistrations);

export default router;
