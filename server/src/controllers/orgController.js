import crypto from 'node:crypto';
import { Organization } from '../models/Organization.js';
import { User } from '../models/User.js';
import { AppError } from '../utils/AppError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

function makeSlug(name) {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  return `${base || 'org'}-${crypto.randomBytes(3).toString('hex')}`;
}

export const listMyOrganizations = asyncHandler(async (req, res) => {
  const organizations = await Organization.find({
    isActive: true,
    $or: [{ ownerId: req.user._id }, { 'members.userId': req.user._id }],
  }).sort({ createdAt: -1 });

  res.json({
    success: true,
    data: { organizations },
  });
});

export const createOrganization = asyncHandler(async (req, res) => {
  const { name, description, settings } = req.body;
  const organization = await Organization.create({
    name,
    slug: makeSlug(name),
    description,
    settings,
    ownerId: req.user._id,
    members: [{ userId: req.user._id, role: 'owner' }],
  });

  res.status(201).json({
    success: true,
    data: { organization },
  });
});

export const getOrganization = asyncHandler(async (req, res) => {
  await req.organization.populate('members.userId', 'name email role');
  res.json({
    success: true,
    data: { organization: req.organization },
  });
});

export const updateOrganization = asyncHandler(async (req, res) => {
  const { name, description, settings } = req.body;
  if (name !== undefined) req.organization.name = name;
  if (description !== undefined) req.organization.description = description;
  if (settings !== undefined) {
    req.organization.settings = { ...req.organization.settings, ...settings };
  }

  await req.organization.save();
  res.json({
    success: true,
    data: { organization: req.organization },
  });
});

export const addOrganizationMember = asyncHandler(async (req, res) => {
  if (String(req.organization.ownerId) !== String(req.user._id)) {
    throw new AppError('Only the organization owner can add members', 403, 'OWNER_REQUIRED');
  }

  const { email, role } = req.body;
  const targetUser = await User.findOne({ email });
  if (!targetUser || !['organizer', 'admin'].includes(targetUser.role)) {
    throw new AppError('Target organizer/admin user not found', 404, 'USER_NOT_FOUND');
  }

  const alreadyMember = req.organization.members.some(
    (m) => String(m.userId) === String(targetUser._id)
  );
  if (alreadyMember) {
    throw new AppError('User is already a member of this organization', 409, 'MEMBER_EXISTS');
  }

  req.organization.members.push({ userId: targetUser._id, role });
  await req.organization.save();

  res.status(201).json({
    success: true,
    data: { organization: req.organization },
  });
});
