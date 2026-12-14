require('dotenv').config({ path: '../../.env' });
const { Pool } = require('pg');
const { createClient } = require('redis');
const { createApp } = require('./app');

async function start() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const cache = createClient({ url: process.env.REDIS_URL });
  cache.on('error', (error) => console.error('Redis error:', error));
  await cache.connect();
  const app = createApp({ pool, cache, jwtSecret: process.env.JWT_SECRET });
  const port = Number(process.env.PORT || 4000);
  const server = app.listen(port, () => console.log(`FinTrack API listening on ${port}`));

  const shutdown = async () => {
    server.close();
    await Promise.all([pool.end(), cache.quit()]);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

start().catch((error) => {
  console.error('API startup failed:', error);
  process.exitCode = 1;
});
