CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS car_parks (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL DEFAULT 'mock',
  city TEXT,
  name TEXT NOT NULL,
  address TEXT,
  parking_type TEXT NOT NULL DEFAULT 'outdoor',
  total_spaces INTEGER NOT NULL DEFAULT 0,
  available_spaces INTEGER,
  ev_spaces INTEGER NOT NULL DEFAULT 0,
  disabled_spaces INTEGER NOT NULL DEFAULT 0,
  height_limit_cm INTEGER,
  hourly_rate INTEGER NOT NULL DEFAULT 0,
  max_daily_rate INTEGER,
  fare_description TEXT,
  service_time TEXT,
  is_24h BOOLEAN NOT NULL DEFAULT false,
  has_ev_charging BOOLEAN NOT NULL DEFAULT false,
  has_disabled_spots BOOLEAN NOT NULL DEFAULT false,
  availability_status TEXT NOT NULL DEFAULT 'unknown',
  raw_payload JSONB,
  geom GEOMETRY(Point, 4326) NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_car_parks_geom ON car_parks USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_car_parks_city ON car_parks (city);
CREATE INDEX IF NOT EXISTS idx_car_parks_status ON car_parks (availability_status);

CREATE TABLE IF NOT EXISTS custom_layers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#6366f1',
  opacity NUMERIC(3, 2) NOT NULL DEFAULT 0.60,
  visible BOOLEAN NOT NULL DEFAULT true,
  geojson JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sync_logs (
  id SERIAL PRIMARY KEY,
  city TEXT,
  source TEXT NOT NULL,
  synced_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  message TEXT,
  synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
