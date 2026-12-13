import 'dotenv/config';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { Organization } from '../src/models/Organization.js';
import { User } from '../src/models/User.js';

async function seedAdmin() {
  const name = process.env.SEED_ADMIN_NAME || 'Fest Admin';
  const email = (process.env.SEED_ADMIN_EMAIL || 'admin@collegefest.edu').toLowerCase().trim();
  const password = process.env.SEED_ADMIN_PASSWORD || 'ChangeMe123!';

  await connectDB();

  let admin = await User.findOne({ email });
  if (!admin) {
    const passwordHash = await User.hashPassword(password);
    admin = await User.create({
      name,
      email,
      passwordHash,
      role: 'admin',
      isActive: true,
    });
    console.log(`[seed] Created initial admin account: ${email}`);
  } else {
    console.log(`[seed] Admin already exists: ${email}`);
  }

  const existingOrg = await Organization.findOne({ ownerId: admin._id });
  if (!existingOrg) {
    await Organization.create({
      name: 'Primary Event Organization',
      slug: 'primary-event-organization',
      description: 'Default organizer workspace for events, workshops, and live check-ins.',
      ownerId: admin._id,
      members: [{ userId: admin._id, role: 'owner' }],
    });
    console.log('[seed] Created default organization for admin');
  }

  await disconnectDB();
}

seedAdmin().catch(async (err) => {
  console.error('[seed] Failed to seed admin:', err);
  await disconnectDB();
  process.exit(1);
});
