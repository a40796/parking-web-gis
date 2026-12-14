import fs from 'node:fs';
import path from 'node:path';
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

  // In production, serve the built frontend from the same origin as the API.
  if (env.staticDir && fs.existsSync(path.join(env.staticDir, 'index.html'))) {
    app.use(express.static(env.staticDir, { maxAge: '1h' }));
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      res.sendFile(path.join(env.staticDir, 'index.html'));
    });
  }

  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[API Error]', err);
    res.status(500).json({
      error: err.message || 'Internal Server Error',
    });
  });

  return app;
}
