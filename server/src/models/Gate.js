import mongoose from 'mongoose';

const gateSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 80,
    },
    location: {
      type: String,
      trim: true,
      maxlength: 140,
      default: '',
    },
    eventId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Event',
      required: true,
      index: true,
    },
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      index: true,
    },
    status: {
      type: String,
      enum: ['open', 'paused', 'closed'],
      default: 'open',
    },
  },
  { timestamps: true }
);

gateSchema.index({ eventId: 1, name: 1 }, { unique: true });
gateSchema.index({ organizationId: 1, eventId: 1 });

export const Gate = mongoose.model('Gate', gateSchema);
