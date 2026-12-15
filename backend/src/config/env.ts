import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config();

function list(value: string | undefined, fallback: string[]): string[] {
  const items = (value || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return items.length > 0 ? items : fallback;
}

export const env = {
  port: Number(process.env.PORT || 3001),
  databaseUrl:
    process.env.DATABASE_URL || 'postgresql://postgres@localhost:5432/parking_gis',
  tdxClientId: process.env.TDX_CLIENT_ID?.trim() || '',
  tdxClientSecret: process.env.TDX_CLIENT_SECRET?.trim() || '',
  /** TDX city codes to keep in sync, e.g. "Taipei,NewTaipei", or "all" for every supported city. */
  tdxCities: list(process.env.TDX_CITIES, ['Taipei']),
  /** Pause between cities in one sync round, to stay well under TDX rate limits. */
  tdxCityDelayMs: Math.max(0, Number(process.env.TDX_CITY_DELAY_MS || 500)),
  /** How often to refresh remaining spaces, in seconds (minimum 60). */
  tdxSyncIntervalSeconds: Math.max(60, Number(process.env.TDX_SYNC_INTERVAL_SECONDS || 120)),
  /** How often to refresh car park info (names, fares, positions), in hours. */
  tdxFullSyncHours: Math.max(1, Number(process.env.TDX_FULL_SYNC_HOURS || 24)),
  /** Set to true to keep the demo car parks next to real TDX data. */
  keepMockData: process.env.KEEP_MOCK_DATA === 'true',
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:9000',
  /** Built frontend folder to serve (e.g. ../frontend/dist/spa). Empty = API only. */
  /** Optional: Albert's self-hosted Gemma API (kotonoha) rewrites place searches. */
  gemmaApiUrl: process.env.GEMMA_API_URL?.trim() || '',
  gemmaUsername: process.env.GEMMA_USERNAME?.trim() || '',
  gemmaPassword: process.env.GEMMA_PASSWORD || '',
  /** Empty = the Gemma server's default model. */
  gemmaModel: process.env.GEMMA_MODEL?.trim() || '',
  gemmaTimeoutMs: Math.max(1000, Number(process.env.GEMMA_TIMEOUT_MS || 10000)),
  /** Optional: Google Places API (New) key for more accurate place search in Taiwan. */
  googleMapsApiKey: process.env.GOOGLE_MAPS_API_KEY?.trim() || '',
  staticDir: process.env.STATIC_DIR ? path.resolve(process.env.STATIC_DIR) : '',
};

export function hasTdxCredentials(): boolean {
  return Boolean(env.tdxClientId && env.tdxClientSecret);
}
