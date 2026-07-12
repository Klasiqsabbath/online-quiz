/**
 * ioredis client singleton.
 * Exports both a default client and a `createRedisClient` factory
 * used by Bull queues and Pub/Sub subscribers (which need their own connection).
 */
import Redis from 'ioredis';
import dotenv from 'dotenv';

dotenv.config();

const REDIS_URL = process.env.REDIS_URL;

if (!REDIS_URL) {
  console.error('[Redis] REDIS_URL environment variable is not set.');
  process.exit(1);
}

/** Creates a new independent Redis connection — use for Bull queues & Pub/Sub. */
export function createRedisClient(): Redis {
  const client = new Redis(REDIS_URL as string, {
    maxRetriesPerRequest: null, // Required by Bull
    enableReadyCheck: false,
    lazyConnect: true,
  });

  client.on('error', (err) => {
    console.error('[Redis] Connection error:', err.message);
  });

  client.on('connect', () => {
    if (process.env.NODE_ENV !== 'test') {
      console.info('[Redis] Connected.');
    }
  });

  return client;
}

/** Default shared Redis client for OTP, sessions, rate-limiting. */
const redisClient = new Redis(REDIS_URL, {
  lazyConnect: true,
  retryStrategy: (times) => {
    const delay = Math.min(times * 100, 3000);
    return delay;
  },
});

redisClient.on('error', (err) => {
  console.error('[Redis] Error:', err.message);
});

redisClient.on('ready', () => {
  if (process.env.NODE_ENV !== 'test') {
    console.info('[Redis] Ready.');
  }
});

export default redisClient;
