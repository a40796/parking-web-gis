import { Router } from 'express';
import { z } from 'zod';
import { discoverOsmParkingInBbox, searchLocations } from '../services/geocodeService.js';
import { queryCarParks } from '../services/parkService.js';

export const parksRouter = Router();

const polygonSchema = z.object({
  type: z.enum(['Polygon', 'MultiPolygon']),
  coordinates: z.array(z.any()),
});

const queryBodySchema = z.object({
  mode: z.enum(['all', 'bbox', 'buffer', 'polygon']).optional().default('all'),
  bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
  center: z.tuple([z.number(), z.number()]).optional(),
  radiusMeters: z.number().min(50).max(50000).optional(),
  polygon: polygonSchema.optional(),
  q: z.string().optional(),
  city: z.string().optional(),
  minAvailable: z.number().min(0).optional(),
  maxHourlyRate: z.number().min(0).optional(),
  minHeightCm: z.number().min(0).optional(),
  hasEv: z.boolean().optional(),
  hasDisabled: z.boolean().optional(),
  is24h: z.boolean().optional(),
  parkingTypes: z.array(z.string()).optional(),
  limit: z.number().min(1).max(2000).optional(),
});

parksRouter.post('/query', async (req, res, next) => {
  try {
    const parsed = queryBodySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid query parameters', details: parsed.error.flatten() });
      return;
    }
    const result = await queryCarParks(parsed.data);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

parksRouter.get('/', async (req, res, next) => {
  try {
    const lat = req.query.lat ? Number(req.query.lat) : undefined;
    const lng = req.query.lng ? Number(req.query.lng) : undefined;
    const radius = req.query.radius ? Number(req.query.radius) : undefined;
    const result = await queryCarParks({
      mode: lat !== undefined && lng !== undefined && radius ? 'buffer' : 'all',
      center: lat !== undefined && lng !== undefined ? [lng, lat] : undefined,
      radiusMeters: radius,
      q: typeof req.query.q === 'string' ? req.query.q : undefined,
      city: typeof req.query.city === 'string' ? req.query.city : undefined,
      hasEv: req.query.hasEv === 'true',
      hasDisabled: req.query.hasDisabled === 'true',
      is24h: req.query.is24h === 'true',
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

parksRouter.post('/export', async (req, res, next) => {
  try {
    const parsed = queryBodySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid export parameters' });
      return;
    }
    const result = await queryCarParks(parsed.data);
    const collection = {
      type: 'FeatureCollection',
      features: result.features,
      metadata: {
        exportedAt: new Date().toISOString(),
        summary: result.summary,
      },
    };
    res.setHeader('Content-Type', 'application/geo+json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="parking-query-result.geojson"',
    );
    res.send(JSON.stringify(collection, null, 2));
  } catch (err) {
    next(err);
  }
});

parksRouter.get('/geocode', async (req, res, next) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    const near = Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : undefined;
    const candidates = await searchLocations(q, near);
    res.json({ candidates });
  } catch (err) {
    next(err);
  }
});

parksRouter.post('/discover', async (req, res, next) => {
  try {
    const schema = z.object({
      bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'bbox [minLng, minLat, maxLng, maxLat] is required' });
      return;
    }
    const result = await discoverOsmParkingInBbox(parsed.data.bbox);
    res.json(result);
  } catch (err) {
    next(err);
  }
});
