import { createApp } from './app.js';
import { env } from './config/env.js';
import { initDatabase } from './db/init.js';
import { pool } from './db/pool.js';
import { seedDatabase } from './db/seed.js';

async function bootstrap() {
  await initDatabase();
  const { rows } = await pool.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM car_parks`,
  );
  if (Number(rows[0]?.count || 0) === 0) {
    const seeded = await seedDatabase();
    console.log(`Auto-seeded ${seeded} initial parking lots.`);
  }

  const app = createApp();
  app.listen(env.port, () => {
    console.log(`ParkGIS Express API listening on http://localhost:${env.port}`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start backend server:', err);
  process.exit(1);
});
