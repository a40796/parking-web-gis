import { Pool } from 'pg';
import { env } from '../config/env.js';

export const pool = new Pool({
  connectionString: env.databaseUrl,
  max: 15,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
});

export function computeAvailabilityStatus(
  total: number,
  available: number | null | undefined,
): 'available' | 'limited' | 'full' | 'unknown' {
  if (available === null || available === undefined || available < 0) {
    return 'unknown';
  }
  if (available === 0) {
    return 'full';
  }
  if (total <= 0) {
    return available > 5 ? 'available' : 'limited';
  }
  const ratio = available / total;
  if (ratio >= 0.3) return 'available';
  if (ratio >= 0.1) return 'limited';
  return 'full';
}
