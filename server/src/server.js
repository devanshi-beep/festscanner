import http from 'node:http';
import { createApp } from './app.js';
import { getQrKeyPair } from './config/crypto.js';
import { connectDB, disconnectDB } from './config/db.js';
import { env } from './config/env.js';
import { initSocketServer } from './services/socketService.js';

async function startServer() {
  getQrKeyPair();
  await connectDB();
  console.log('[db] Connected to MongoDB');

  const app = createApp();
  const server = http.createServer(app);
  initSocketServer(server);

  server.listen(env.PORT, () => {
    console.log(`[server] FEST CHECK-IN API + Socket.IO listening on http://localhost:${env.PORT}`);
  });

  const shutdown = async (signal) => {
    console.log(`[server] Received ${signal}, shutting down gracefully...`);
    server.close(async () => {
      await disconnectDB();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

startServer().catch((err) => {
  console.error('[server] Fatal startup error:', err);
  process.exit(1);
});
