import { Router } from 'express';
import {
  getPublicKey,
  getOfflineBundle,
  getScanHistory,
  scanOnline,
  syncOffline,
  checkOutTicket,
} from '../controllers/checkinController.js';
import { requireAuth } from '../middleware/auth.js';
import { requireRole } from '../middleware/rbac.js';
import { requireScannerAccess } from '../middleware/tenantAuth.js';
import { validate } from '../middleware/validate.js';
import { eventIdParamSchema } from '../validators/eventValidators.js';
import {
  scanTicketSchema,
  syncBatchSchema,
} from '../validators/operationsValidators.js';

const router = Router();

router.use(requireAuth, requireRole('volunteer', 'organizer', 'admin'));

router.get('/public-key', getPublicKey);
router.get(
  '/offline-bundle/:eventId',
  validate(eventIdParamSchema),
  requireScannerAccess,
  getOfflineBundle
);
router.post('/scan', validate(scanTicketSchema), requireScannerAccess, scanOnline);
router.post('/checkout', validate(scanTicketSchema), requireScannerAccess, checkOutTicket);
router.post('/sync', validate(syncBatchSchema), requireScannerAccess, syncOffline);
router.get('/history', requireScannerAccess, getScanHistory);

export default router;
