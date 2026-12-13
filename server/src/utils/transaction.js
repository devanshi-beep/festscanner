import mongoose from 'mongoose';

/**
 * Executes work inside a MongoDB ACID transaction on replica-set / Atlas clusters,
 * and gracefully runs without a session on standalone local MongoDB instances.
 */
export async function runWithTransaction(workFn) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await workFn(session);
    });
    return result;
  } catch (err) {
    const isStandaloneError =
      err?.code === 20 ||
      /Transaction numbers are only allowed on a replica set/i.test(err?.message || '');
    if (isStandaloneError) {
      return workFn(null);
    }
    throw err;
  } finally {
    await session.endSession();
  }
}
