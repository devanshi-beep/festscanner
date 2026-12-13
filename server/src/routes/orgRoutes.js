import { Router } from 'express';
import {
  addOrganizationMember,
  createOrganization,
  getOrganization,
  listMyOrganizations,
  updateOrganization,
} from '../controllers/orgController.js';
import { requireAuth } from '../middleware/auth.js';
import { requireRole } from '../middleware/rbac.js';
import { requireOrgMember } from '../middleware/tenantAuth.js';
import { validate } from '../middleware/validate.js';
import {
  addOrgMemberSchema,
  createOrgSchema,
  updateOrgSchema,
} from '../validators/orgValidators.js';

const router = Router();

router.use(requireAuth, requireRole('organizer', 'admin'));

router.get('/my', listMyOrganizations);
router.post('/', validate(createOrgSchema), createOrganization);
router.get('/:orgId', requireOrgMember, getOrganization);
router.patch('/:orgId', validate(updateOrgSchema), requireOrgMember, updateOrganization);
router.post(
  '/:orgId/members',
  validate(addOrgMemberSchema),
  requireOrgMember,
  addOrganizationMember
);

export default router;
