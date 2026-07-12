/**
 * Server entry point.
 * Validates env, connects to Postgres + Redis, then starts HTTP server.
 */

// Import env first — exits on invalid config
import './config/env';

import { createApp } from './app';
import { env } from './config/env';
import prisma from './config/prisma';
import redisClient from './config/redis';

async function bootstrap() {
  // Verify DB connectivity
  try {
    await prisma.$connect();
    console.info('[Prisma] Connected to PostgreSQL.');
  } catch (err) {
    console.error('[Prisma] Failed to connect:', err);
    process.exit(1);
  }

  // Verify Redis connectivity
  try {
    await redisClient.connect();
    console.info('[Redis] Connection established.');
  } catch (err) {
    console.error('[Redis] Failed to connect:', err);
    process.exit(1);
  }

  const app = createApp();
  const port = env.PORT;

  const server = app.listen(port, () => {
    console.info(`[Server] Listening on http://localhost:${port} (${env.NODE_ENV})`);
  });

  // Graceful shutdown
  const shutdown = async (signal: string) => {
    console.info(`[Server] Received ${signal}. Shutting down gracefully...`);
    server.close(async () => {
      await prisma.$disconnect();
      await redisClient.quit();
      console.info('[Server] Shutdown complete.');
      process.exit(0);
    });
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

bootstrap().catch((err) => {
  console.error('[Bootstrap] Fatal error:', err);
  process.exit(1);
});
