import 'dotenv/config';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { getQrKeyPair } from '../src/config/crypto.js';
import { Event } from '../src/models/Event.js';
import { Gate } from '../src/models/Gate.js';
import { Organization } from '../src/models/Organization.js';
import { Registration } from '../src/models/Registration.js';
import { Ticket } from '../src/models/Ticket.js';
import { User } from '../src/models/User.js';
import { VolunteerAssignment } from '../src/models/VolunteerAssignment.js';
import {
  createSignedTicketCrypto,
  generateRegistrationCode,
  generateTicketCode,
} from '../src/services/qrService.js';

async function seedDemo() {
  getQrKeyPair();
  await connectDB();

  // 1. Ensure Admin / Organizer + Organization
  const adminEmail = (process.env.SEED_ADMIN_EMAIL || 'admin@collegefest.edu').toLowerCase().trim();
  let admin = await User.findOne({ email: adminEmail });
  if (!admin) {
    admin = await User.create({
      name: 'Fest Admin',
      email: adminEmail,
      passwordHash: await User.hashPassword('ChangeMe123!'),
      role: 'admin',
    });
  }

  let org = await Organization.findOne({ ownerId: admin._id });
  if (!org) {
    org = await Organization.create({
      name: 'Demo Events Organization',
      slug: 'demo-events-organization',
      description: 'Development organizer workspace supporting fests, concerts, workshops, and summits.',
      ownerId: admin._id,
      members: [{ userId: admin._id, role: 'owner' }],
    });
  }

  // 2. Seed two independent events under the same organization
  const now = Date.now();
  const eventsData = [
    {
      name: process.env.SEED_EVENT_1_NAME || 'Dev Test Event Alpha',
      slug: 'dev-test-event-alpha',
      category: '',
      description: 'Development fixture event for local testing.',
      venue: 'Test Venue 1',
      startTime: new Date(now + 24 * 60 * 60 * 1000),
      endTime: new Date(now + 72 * 60 * 60 * 1000),
      registrationStart: new Date(now - 24 * 60 * 60 * 1000),
      registrationEnd: new Date(now + 48 * 60 * 60 * 1000),
      capacity: 3000,
      status: 'published',
      customFields: [
        { key: 'department', label: 'Department / Group', type: 'text', required: false, placeholder: 'Optional' },
      ],
      ticketBranding: { accentColor: '#FF7043' },
      gates: ['Main Entry', 'Gate B'],
    },
    {
      name: process.env.SEED_EVENT_2_NAME || 'Dev Test Event Beta',
      slug: 'dev-test-event-beta',
      category: '',
      description: 'Second development fixture event for local testing.',
      venue: 'Test Venue 2',
      startTime: new Date(now + 48 * 60 * 60 * 1000),
      endTime: new Date(now + 60 * 60 * 60 * 1000),
      registrationStart: new Date(now - 24 * 60 * 60 * 1000),
      registrationEnd: new Date(now + 48 * 60 * 60 * 1000),
      capacity: 400,
      status: 'published',
      customFields: [
        { key: 'organization', label: 'Organization', type: 'text', required: true, placeholder: 'Org name' },
      ],
      ticketBranding: { accentColor: '#42BDB0' },
      gates: ['Entry Gate 1'],
    },
  ];

  const createdEvents = [];
  for (const evtSpec of eventsData) {
    let evt = await Event.findOne({ organizationId: org._id, slug: evtSpec.slug });
    if (!evt) {
      const { gates, ...fields } = evtSpec;
      evt = await Event.create({
        ...fields,
        organizationId: org._id,
        createdBy: admin._id,
      });
      await Gate.insertMany(
        gates.map((gName) => ({
          name: gName,
          location: evt.venue,
          eventId: evt._id,
          organizationId: org._id,
          status: 'open',
        }))
      );
    }
    createdEvents.push(evt);
  }

  const mainEvent = createdEvents[0];
  const mainGates = await Gate.find({ eventId: mainEvent._id });

  // 3. Seed Volunteer & Assign to Main Event
  const volEmail = 'volunteer@collegefest.edu';
  let volunteer = await User.findOne({ email: volEmail });
  if (!volunteer) {
    volunteer = await User.create({
      name: 'Kabir Mehta',
      email: volEmail,
      passwordHash: await User.hashPassword('Volunteer123!'),
      role: 'volunteer',
    });
  }

  await VolunteerAssignment.findOneAndUpdate(
    { volunteerId: volunteer._id, eventId: mainEvent._id },
    {
      $set: {
        organizationId: org._id,
        assignedGates: mainGates.map((g) => g._id),
        isActive: true,
      },
    },
    { upsert: true }
  );

  // 4. Seed Sample Attendee + Registration + Signed Ticket
  const attEmail = 'ananya@collegefest.edu';
  let attendee = await User.findOne({ email: attEmail });
  if (!attendee) {
    attendee = await User.create({
      name: 'Ananya Rao',
      email: attEmail,
      passwordHash: await User.hashPassword('Attendee123!'),
      role: 'attendee',
      studentId: 'CS2026-042',
      department: 'Computer Science & Engineering',
      year: '3rd Year',
    });
  }

  const existingReg = await Registration.findOne({
    eventId: mainEvent._id,
    'attendee.email': attEmail,
  });

  if (!existingReg) {
    const regCode = generateRegistrationCode();
    const ticketCode = generateTicketCode();
    const reg = await Registration.create({
      registrationId: regCode,
      eventId: mainEvent._id,
      organizationId: org._id,
      userId: attendee._id,
      attendee: {
        name: attendee.name,
        email: attendee.email,
        externalId: 'CS2026-042',
        department: attendee.department,
        year: attendee.year,
      },
      status: 'confirmed',
    });

    const cryptoData = createSignedTicketCrypto({
      ticketId: ticketCode,
      eventId: mainEvent._id,
      registrationId: reg._id,
      expiresAt: mainEvent.endTime,
    });

    await Ticket.create({
      ticketId: ticketCode,
      registrationId: reg._id,
      eventId: mainEvent._id,
      organizationId: org._id,
      userId: attendee._id,
      crypto: cryptoData,
      status: 'valid',
      expiresAt: mainEvent.endTime,
    });

    await Event.findByIdAndUpdate(mainEvent._id, { $inc: { registeredCount: 1 } });
  }

  console.log('[seedDemo] Demo accounts ready:');
  console.log(`  Admin/Organizer : ${adminEmail} / ChangeMe123!`);
  console.log(`  Volunteer       : ${volEmail} / Volunteer123!`);
  console.log(`  Attendee        : ${attEmail} / Attendee123!`);

  await disconnectDB();
}

seedDemo().catch(async (err) => {
  console.error('[seedDemo] Failed:', err);
  await disconnectDB();
  process.exit(1);
});
