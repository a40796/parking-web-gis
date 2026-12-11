import cors from 'cors';
import express, { NextFunction, Request, Response } from 'express';
import { env } from './config/env.js';
import { layersRouter } from './routes/layers.js';
import { parksRouter } from './routes/parks.js';
import { routesRouter } from './routes/routes.js';
import { syncRouter } from './routes/sync.js';

export function createApp() {
  const app = express();

  app.use(
    cors({
      origin: env.corsOrigin,
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '5mb' }));

  app.use('/api/parks', parksRouter);
  app.use('/api/routes', routesRouter);
  app.use('/api/layers', layersRouter);
  app.use('/api', syncRouter);

  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[API Error]', err);
    res.status(500).json({
      error: err.message || 'Internal Server Error',
    });
  });

  return app;
}
