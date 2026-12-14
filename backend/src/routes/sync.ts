import { Router } from 'express';
import { env, hasTdxCredentials } from '../config/env.js';
import { pool } from '../db/pool.js';
import { simulateAvailabilityTick } from '../db/seed.js';
import {
  getLastSync,
  isSupportedCity,
  syncParkingData,
  TDX_SUPPORTED_CITIES,
} from '../services/tdxService.js';

export const syncRouter = Router();

syncRouter.get('/health', async (_req, res) => {
  try {
    const dbRes = await pool.query<{ total: string; tdx: string; postgis: string }>(
      `SELECT COUNT(*)::text AS total,
              COUNT(*) FILTER (WHERE source = 'tdx')::text AS tdx,
              PostGIS_Lib_Version() AS postgis
       FROM car_parks`,
    );
    res.json({
      ok: true,
      database: 'connected',
      postgisVersion: dbRes.rows[0]?.postgis,
      totalParkingLots: Number(dbRes.rows[0]?.total || 0),
      tdxParkingLots: Number(dbRes.rows[0]?.tdx || 0),
      tdxConfigured: hasTdxCredentials(),
      tdxCities: env.tdxCities,
      syncIntervalSeconds: env.tdxSyncIntervalSeconds,
      lastSync: await getLastSync(),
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
    const requested =
      typeof req.body?.city === 'string' && req.body.city.trim() ? req.body.city.trim() : null;
    if (requested && !isSupportedCity(requested)) {
      res.status(400).json({ error: `不支援的城市代碼：${requested}` });
      return;
    }
    const cities = requested ? [requested] : env.tdxCities;
    const results = [];
    for (const city of cities) {
      results.push(await syncParkingData(city));
      if (!hasTdxCredentials()) break; // simulation is not per city
    }
    const failed = results.find((r) => r.mode === 'error');
    res.json({
      mode: failed ? 'error' : results[0]?.mode ?? 'mock',
      city: cities.join(','),
      syncedCount: results.reduce((n, r) => n + r.syncedCount, 0),
      message: results.map((r) => r.message).join('\n'),
      results,
    });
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
