import mongoose from 'mongoose';

const customFieldSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, trim: true },
    label: { type: String, required: true, trim: true },
    type: {
      type: String,
      enum: ['text', 'number', 'email', 'phone', 'select'],
      default: 'text',
    },
    required: { type: Boolean, default: false },
    placeholder: { type: String, trim: true, default: '' },
    options: { type: [String], default: [] },
  },
  { _id: false }
);

const eventSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 3,
      maxlength: 160,
    },
    slug: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    category: {
      type: String,
      trim: true,
      maxlength: 80,
      default: '',
      index: true,
    },
    organizerName: {
      type: String,
      trim: true,
      maxlength: 140,
      default: '',
    },
    description: {
      type: String,
      trim: true,
      maxlength: 2000,
      default: '',
    },
    banner: {
      type: String,
      trim: true,
      default: '',
    },
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      index: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    startTime: {
      type: Date,
      required: true,
    },
    endTime: {
      type: Date,
      required: true,
    },
    venue: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    registrationStart: {
      type: Date,
      default: Date.now,
    },
    registrationEnd: {
      type: Date,
      required: true,
    },
    capacity: {
      type: Number,
      required: true,
      min: 1,
      max: 1000000,
    },
    registeredCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    checkedInCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    customFields: {
      type: [customFieldSchema],
      default: [],
    },
    registrationSettings: {
      preventDuplicateEmail: { type: Boolean, default: true },
      registrationOpen: { type: Boolean, default: true },
    },
    ticketBranding: {
      logo: { type: String, trim: true, default: '' },
      accentColor: { type: String, trim: true, default: '#FFC857' },
    },
    ticketConfig: {
      entryInstructions: {
        type: String,
        trim: true,
        maxlength: 400,
        default: 'Present this QR ticket at your assigned entry gate along with valid ID.',
      },
      expireAtEventEnd: { type: Boolean, default: true },
    },
    offlinePolicy: {
      type: String,
      enum: ['strict', 'provisional'],
      default: 'provisional',
    },
    status: {
      type: String,
      enum: ['draft', 'published', 'ongoing', 'completed', 'cancelled', 'archived'],
      default: 'published',
      index: true,
    },
  },
  { timestamps: true }
);

eventSchema.index({ slug: 1 }, { unique: true });
eventSchema.index({ organizationId: 1, status: 1, startTime: 1 });
eventSchema.index({ status: 1, registrationEnd: 1 });

export const Event = mongoose.model('Event', eventSchema);
