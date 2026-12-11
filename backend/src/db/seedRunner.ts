import { initDatabase } from './init.js';
import { pool } from './pool.js';
import { seedDatabase } from './seed.js';

async function main() {
  await initDatabase();
  const count = await seedDatabase();
  console.log(`Seeded ${count} parking lots into PostGIS.`);
  await pool.end();
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
