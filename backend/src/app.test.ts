import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { initDatabase } from './db/init.js';
import { pool } from './db/pool.js';
import { seedDatabase } from './db/seed.js';
import { buildFallbackLeg } from './services/routeService.js';

const app = createApp();

beforeAll(async () => {
  await initDatabase();
  await seedDatabase();
});

afterAll(async () => {
  await pool.end();
});

describe('Route Service Helpers', () => {
  it('calculates driving and walking fallback legs reasonably', () => {
    const drive = buildFallbackLeg([121.56, 25.03], [121.57, 25.04], 'driving');
    const walk = buildFallbackLeg([121.56, 25.03], [121.564, 25.033], 'walking');

    expect(drive.fallback).toBe(true);
    expect(drive.distanceMeters).toBeGreaterThan(1000);
    expect(drive.durationMinutes).toBeGreaterThanOrEqual(1);
    expect(drive.geometry.type).toBe('LineString');

    expect(walk.mode).toBe('walking');
    expect(walk.distanceMeters).toBeGreaterThan(300);
    expect(walk.durationMinutes).toBeGreaterThanOrEqual(3);
  });
});

describe('ParkGIS Express + PostGIS API', () => {
  it('GET /api/health returns PostGIS version and seeded count', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.database).toBe('connected');
    expect(res.body.totalParkingLots).toBeGreaterThanOrEqual(40);
  });

  it('POST /api/parks/query supports PostGIS buffer query with distance_meters', async () => {
    const res = await request(app)
      .post('/api/parks/query')
      .send({
        mode: 'buffer',
        center: [121.5645, 25.0339],
        radiusMeters: 800,
      });

    expect(res.status).toBe(200);
    expect(res.body.type).toBe('FeatureCollection');
    expect(res.body.features.length).toBeGreaterThanOrEqual(3);
    expect(res.body.summary.queryAreaSqKm).toBeCloseTo(2.011, 2);

    for (const f of res.body.features) {
      expect(f.properties.distance_meters).toBeLessThanOrEqual(800);
    }
  });

  it('POST /api/parks/query supports PostGIS polygon ST_Within query', async () => {
    const res = await request(app)
      .post('/api/parks/query')
      .send({
        mode: 'polygon',
        polygon: {
          type: 'Polygon',
          coordinates: [
            [
              [121.558, 25.029],
              [121.57, 25.029],
              [121.57, 25.04],
              [121.558, 25.04],
              [121.558, 25.029],
            ],
          ],
        },
      });

    expect(res.status).toBe(200);
    expect(res.body.features.length).toBeGreaterThanOrEqual(3);
    expect(res.body.summary.queryAreaSqKm).toBeGreaterThan(1);
  });

  it('POST /api/parks/query filters by EV charging, height limit, and max hourly rate', async () => {
    const res = await request(app)
      .post('/api/parks/query')
      .send({
        mode: 'all',
        hasEv: true,
        minHeightCm: 200,
        maxHourlyRate: 40,
      });

    expect(res.status).toBe(200);
    expect(res.body.features.length).toBeGreaterThan(0);
    for (const f of res.body.features) {
      expect(f.properties.has_ev_charging).toBe(true);
      expect(f.properties.hourly_rate).toBeLessThanOrEqual(40);
      if (f.properties.height_limit_cm !== null) {
        expect(f.properties.height_limit_cm).toBeGreaterThanOrEqual(200);
      }
    }
  });

  it('POST /api/parks/export returns downloadable GeoJSON', async () => {
    const res = await request(app)
      .post('/api/parks/export')
      .send({ mode: 'all', city: 'Taipei' });

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('application/geo+json');
    const parsed = JSON.parse(res.text);
    expect(parsed.type).toBe('FeatureCollection');
    expect(parsed.features.length).toBeGreaterThan(5);
  });

  it('supports CRUD lifecycle for /api/layers', async () => {
    const createRes = await request(app)
      .post('/api/layers')
      .send({
        name: '測試行政區多邊形',
        color: '#ef4444',
        opacity: 0.5,
        geojson: {
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              properties: { label: 'Zone A' },
              geometry: {
                type: 'Polygon',
                coordinates: [
                  [
                    [121.55, 25.03],
                    [121.57, 25.03],
                    [121.57, 25.04],
                    [121.55, 25.04],
                    [121.55, 25.03],
                  ],
                ],
              },
            },
          ],
        },
      });

    expect(createRes.status).toBe(201);
    const layerId = createRes.body.layer.id;

    const listRes = await request(app).get('/api/layers');
    expect(listRes.status).toBe(200);
    expect(listRes.body.layers.some((l: { id: string }) => l.id === layerId)).toBe(true);

    const patchRes = await request(app)
      .patch(`/api/layers/${layerId}`)
      .send({ visible: false, opacity: 0.8 });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.layer.visible).toBe(false);
    expect(patchRes.body.layer.opacity).toBeCloseTo(0.8);

    const delRes = await request(app).delete(`/api/layers/${layerId}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body.deleted).toBe(true);
  });

  it('POST /api/routes/plan validates body and returns dual route structure', async () => {
    const badRes = await request(app).post('/api/routes/plan').send({ origin: 'bad' });
    expect(badRes.status).toBe(400);

    const okRes = await request(app)
      .post('/api/routes/plan')
      .send({
        origin: [121.55, 25.035],
        parking: [121.5645, 25.0339],
        destination: [121.567, 25.036],
      });
    expect(okRes.status).toBe(200);
    expect(okRes.body.driveLeg.geometry.type).toBe('LineString');
    expect(okRes.body.walkLeg.geometry.type).toBe('LineString');
    expect(okRes.body.totalDurationMinutes).toBeGreaterThanOrEqual(2);
  });
});
