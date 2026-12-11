import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool.js';

export const layersRouter = Router();

const createLayerSchema = z.object({
  name: z.string().min(1).max(120),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional().default('#6366f1'),
  opacity: z.number().min(0.1).max(1).optional().default(0.6),
  geojson: z.object({
    type: z.literal('FeatureCollection'),
    features: z.array(z.any()),
  }),
});

const patchLayerSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  opacity: z.number().min(0.1).max(1).optional(),
  visible: z.boolean().optional(),
});

layersRouter.get('/', async (_req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, name, color, opacity::float8 AS opacity, visible, geojson, created_at
       FROM custom_layers
       ORDER BY created_at DESC`,
    );
    res.json({ layers: rows });
  } catch (err) {
    next(err);
  }
});

layersRouter.post('/', async (req, res, next) => {
  try {
    const parsed = createLayerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid GeoJSON layer payload', details: parsed.error.flatten() });
      return;
    }
    const { name, color, opacity, geojson } = parsed.data;
    const { rows } = await pool.query(
      `INSERT INTO custom_layers (name, color, opacity, visible, geojson)
       VALUES ($1, $2, $3, true, $4)
       RETURNING id, name, color, opacity::float8 AS opacity, visible, geojson, created_at`,
      [name, color, opacity, JSON.stringify(geojson)],
    );
    res.status(201).json({ layer: rows[0] });
  } catch (err) {
    next(err);
  }
});

layersRouter.patch('/:id', async (req, res, next) => {
  try {
    const parsed = patchLayerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid layer update payload' });
      return;
    }
    const fields: string[] = [];
    const values: unknown[] = [];

    for (const [key, value] of Object.entries(parsed.data)) {
      if (value !== undefined) {
        values.push(value);
        fields.push(`${key} = $${values.length}`);
      }
    }
    if (fields.length === 0) {
      res.status(400).json({ error: 'No fields to update' });
      return;
    }
    values.push(req.params.id);
    const { rows } = await pool.query(
      `UPDATE custom_layers SET ${fields.join(', ')}
       WHERE id = $${values.length}
       RETURNING id, name, color, opacity::float8 AS opacity, visible, geojson, created_at`,
      values,
    );
    if (rows.length === 0) {
      res.status(404).json({ error: 'Layer not found' });
      return;
    }
    res.json({ layer: rows[0] });
  } catch (err) {
    next(err);
  }
});

layersRouter.delete('/:id', async (req, res, next) => {
  try {
    const { rowCount } = await pool.query(
      `DELETE FROM custom_layers WHERE id = $1`,
      [req.params.id],
    );
    if (!rowCount) {
      res.status(404).json({ error: 'Layer not found' });
      return;
    }
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});
