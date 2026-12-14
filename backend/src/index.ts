import { createApp } from './app.js';
import { env, hasTdxCredentials } from './config/env.js';
import { initDatabase } from './db/init.js';
import { pool } from './db/pool.js';
import { seedDatabase } from './db/seed.js';
import { startTdxScheduler } from './services/syncScheduler.js';

async function bootstrap() {
  await initDatabase();

  // Demo data is only for running without TDX keys.
  if (!hasTdxCredentials()) {
    const { rows } = await pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM car_parks`,
    );
    if (Number(rows[0]?.count || 0) === 0) {
      const seeded = await seedDatabase();
      console.log(`Auto-seeded ${seeded} demo parking lots (no TDX keys set).`);
    }
  }

  const app = createApp();
  app.listen(env.port, () => {
    console.log(`ParkGIS Express API listening on http://localhost:${env.port}`);
    startTdxScheduler();
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start backend server:', err);
  process.exit(1);
});
