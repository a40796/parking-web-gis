import { Router } from 'express';
import { z } from 'zod';
import { planDualRoute } from '../services/routeService.js';

export const routesRouter = Router();

const coordSchema = z.tuple([z.number(), z.number()]);

const planSchema = z.object({
  origin: coordSchema,
  parking: coordSchema,
  destination: coordSchema.optional(),
});

routesRouter.post('/plan', async (req, res, next) => {
  try {
    const parsed = planSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid route coordinates', details: parsed.error.flatten() });
      return;
    }
    const plan = await planDualRoute(parsed.data);
    res.json(plan);
  } catch (err) {
    next(err);
  }
});
