const Redis = require('ioredis');

// Creates a Redis connection (supports REDIS_URL for cloud deployments like Render/Railway/Upstash)
function createRedisClient() {
  if (process.env.REDIS_URL) {
    return new Redis(process.env.REDIS_URL, {
      tls: process.env.REDIS_URL.startsWith('rediss://') ? { rejectUnauthorized: false } : undefined,
      retryStrategy: (times) => Math.min(times * 50, 2000),
    });
  }
  return new Redis({
    host: process.env.REDIS_HOST || 'localhost',
    port: parseInt(process.env.REDIS_PORT) || 6379,
    password: process.env.REDIS_PASSWORD || undefined,
    retryStrategy: (times) => Math.min(times * 50, 2000),
  });
}

// Publisher client - sends events to Redis pub/sub channel
const publisher = createRedisClient();

// Subscriber client - listens to Redis pub/sub channel
const subscriber = createRedisClient();

// General-purpose Redis client for cache / presence
const redisClient = createRedisClient();

publisher.on('connect',   () => console.log('[Redis] Publisher connected'));
subscriber.on('connect',  () => console.log('[Redis] Subscriber connected'));
redisClient.on('connect', () => console.log('[Redis] Client connected'));

publisher.on('error',   (err) => console.error('[Redis] Publisher error:', err.message));
subscriber.on('error',  (err) => console.error('[Redis] Subscriber error:', err.message));
redisClient.on('error', (err) => console.error('[Redis] Client error:', err.message));

module.exports = { publisher, subscriber, redisClient };
