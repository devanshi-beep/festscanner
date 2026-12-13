import mongoose from 'mongoose';
import { env } from './env.js';

/**
 * Establishes MongoDB connection via Mongoose.
 */
export async function connectDB(uri = env.MONGODB_URI) {
  mongoose.set('strictQuery', true);
  await mongoose.connect(uri);
  return mongoose.connection;
}

/**
 * Cleanly closes MongoDB connection during shutdown.
 */
export async function disconnectDB() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}
