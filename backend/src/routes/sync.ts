import { Router } from 'express';
import { hasTdxCredentials } from '../config/env.js';
import { pool } from '../db/pool.js';
import { simulateAvailabilityTick } from '../db/seed.js';
import { syncParkingData, TDX_SUPPORTED_CITIES } from '../services/tdxService.js';

export const syncRouter = Router();

syncRouter.get('/health', async (_req, res) => {
  try {
    const dbRes = await pool.query<{ total: string; postgis: string }>(
      `SELECT COUNT(*)::text AS total, PostGIS_Lib_Version() AS postgis FROM car_parks`,
    );
    res.json({
      ok: true,
      database: 'connected',
      postgisVersion: dbRes.rows[0]?.postgis,
      totalParkingLots: Number(dbRes.rows[0]?.total || 0),
      tdxConfigured: hasTdxCredentials(),
      supportedCities: TDX_SUPPORTED_CITIES,
    });
  } catch (err) {
    res.status(500).json({
      ok: false,
      database: 'error',
      error: err instanceof Error ? err.message : 'Database connection failed',
    });
  }
});

syncRouter.post('/sync', async (req, res, next) => {
  try {
    const city =
      typeof req.body?.city === 'string' && req.body.city.trim()
        ? req.body.city.trim()
        : 'Taipei';
    const result = await syncParkingData(city);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

syncRouter.post('/simulate', async (_req, res, next) => {
  try {
    const updated = await simulateAvailabilityTick();
    res.json({
      mode: 'mock-sim',
      updatedCount: updated,
      message: `已模擬更新 ${updated} 座停車場即時剩餘車位。`,
    });
  } catch (err) {
    next(err);
  }
});
