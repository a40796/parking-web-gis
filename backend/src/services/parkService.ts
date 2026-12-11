import { pool } from '../db/pool.js';
import type { GeoJsonMultiPolygon, GeoJsonPolygon } from '../types/geojson.js';

export interface ParkQueryOptions {
  mode?: 'all' | 'bbox' | 'buffer' | 'polygon';
  bbox?: [number, number, number, number]; // [minLng, minLat, maxLng, maxLat]
  center?: [number, number]; // [lng, lat]
  radiusMeters?: number;
  polygon?: GeoJsonPolygon | GeoJsonMultiPolygon;
  q?: string;
  city?: string;
  minAvailable?: number;
  maxHourlyRate?: number;
  minHeightCm?: number;
  hasEv?: boolean;
  hasDisabled?: boolean;
  is24h?: boolean;
  parkingTypes?: string[];
  limit?: number;
}

export interface ParkFeatureProperties {
  id: string;
  source: string;
  city: string | null;
  name: string;
  address: string | null;
  parking_type: string;
  total_spaces: number;
  available_spaces: number | null;
  ev_spaces: number;
  disabled_spaces: number;
  height_limit_cm: number | null;
  hourly_rate: number;
  max_daily_rate: number | null;
  fare_description: string | null;
  service_time: string | null;
  is_24h: boolean;
  has_ev_charging: boolean;
  has_disabled_spots: boolean;
  availability_status: string;
  updated_at: string;
  distance_meters: number | null;
}

export interface ParkQueryResult {
  type: 'FeatureCollection';
  features: Array<{
    type: 'Feature';
    id: string;
    geometry: { type: 'Point'; coordinates: [number, number] };
    properties: ParkFeatureProperties;
  }>;
  summary: {
    totalLots: number;
    totalSpaces: number;
    availableSpaces: number;
    avgHourlyRate: number;
    occupancyRate: number | null;
    queryAreaSqKm: number | null;
  };
}

export async function queryCarParks(
  opts: ParkQueryOptions,
): Promise<ParkQueryResult> {
  const conditions: string[] = [];
  const params: unknown[] = [];

  const pushParam = (val: unknown): string => {
    params.push(val);
    return `$${params.length}`;
  };

  let distanceExpr = 'NULL::double precision AS distance_meters';

  if (opts.center) {
    const lngP = pushParam(opts.center[0]);
    const latP = pushParam(opts.center[1]);
    distanceExpr = `ROUND(ST_Distance(geom::geography, ST_SetSRID(ST_MakePoint(${lngP}, ${latP}), 4326)::geography))::integer AS distance_meters`;

    if (opts.mode === 'buffer' && opts.radiusMeters && opts.radiusMeters > 0) {
      const radP = pushParam(opts.radiusMeters);
      conditions.push(
        `ST_DWithin(geom::geography, ST_SetSRID(ST_MakePoint(${lngP}, ${latP}), 4326)::geography, ${radP})`,
      );
    }
  }

  let queryAreaSqKm: number | null = null;
  if (opts.mode === 'buffer' && opts.radiusMeters) {
    queryAreaSqKm = Number(
      ((Math.PI * opts.radiusMeters * opts.radiusMeters) / 1_000_000).toFixed(3),
    );
  }

  if (opts.mode === 'polygon' && opts.polygon) {
    const polyP = pushParam(JSON.stringify(opts.polygon));
    conditions.push(
      `ST_Within(geom, ST_SetSRID(ST_GeomFromGeoJSON(${polyP}), 4326))`,
    );
    const areaRes = await pool.query<{ area_sqkm: number }>(
      `SELECT ROUND((ST_Area(ST_SetSRID(ST_GeomFromGeoJSON($1), 4326)::geography) / 1000000.0)::numeric, 3)::double precision AS area_sqkm`,
      [JSON.stringify(opts.polygon)],
    );
    queryAreaSqKm = areaRes.rows[0]?.area_sqkm ?? null;
  }

  if (opts.mode === 'bbox' && opts.bbox) {
    const [minLng, minLat, maxLng, maxLat] = opts.bbox;
    const p1 = pushParam(minLng);
    const p2 = pushParam(minLat);
    const p3 = pushParam(maxLng);
    const p4 = pushParam(maxLat);
    conditions.push(
      `geom && ST_MakeEnvelope(${p1}, ${p2}, ${p3}, ${p4}, 4326)`,
    );
  }

  if (opts.q && opts.q.trim()) {
    const qP = pushParam(`%${opts.q.trim()}%`);
    conditions.push(`(name ILIKE ${qP} OR COALESCE(address, '') ILIKE ${qP} OR COALESCE(city, '') ILIKE ${qP})`);
  }

  if (opts.city && opts.city.trim()) {
    const cityP = pushParam(opts.city.trim());
    conditions.push(`city = ${cityP}`);
  }

  if (typeof opts.minAvailable === 'number' && opts.minAvailable > 0) {
    const minP = pushParam(opts.minAvailable);
    conditions.push(`available_spaces >= ${minP}`);
  }

  if (typeof opts.maxHourlyRate === 'number' && opts.maxHourlyRate >= 0) {
    const rateP = pushParam(opts.maxHourlyRate);
    conditions.push(`hourly_rate <= ${rateP}`);
  }

  if (typeof opts.minHeightCm === 'number' && opts.minHeightCm > 0) {
    const hP = pushParam(opts.minHeightCm);
    conditions.push(`(height_limit_cm IS NULL OR height_limit_cm >= ${hP})`);
  }

  if (opts.hasEv) {
    conditions.push(`has_ev_charging = true`);
  }

  if (opts.hasDisabled) {
    conditions.push(`has_disabled_spots = true`);
  }

  if (opts.is24h) {
    conditions.push(`is_24h = true`);
  }

  if (opts.parkingTypes && opts.parkingTypes.length > 0) {
    const typesP = pushParam(opts.parkingTypes);
    conditions.push(`parking_type = ANY(${typesP}::text[])`);
  }

  const whereClause =
    conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const limit = Math.min(Math.max(opts.limit ?? 500, 1), 2000);
  const limitP = pushParam(limit);

  const orderBy = opts.center
    ? 'ORDER BY distance_meters ASC NULLS LAST, available_spaces DESC NULLS LAST'
    : 'ORDER BY available_spaces DESC NULLS LAST, name ASC';

  const sql = `
    SELECT
      id, source, city, name, address, parking_type,
      total_spaces, available_spaces, ev_spaces, disabled_spaces,
      height_limit_cm, hourly_rate, max_daily_rate, fare_description,
      service_time, is_24h, has_ev_charging, has_disabled_spots,
      availability_status, updated_at,
      ST_X(geom) AS lng,
      ST_Y(geom) AS lat,
      ${distanceExpr}
    FROM car_parks
    ${whereClause}
    ${orderBy}
    LIMIT ${limitP}
  `;

  const { rows } = await pool.query(sql, params);

  let totalSpaces = 0;
  let availableSpaces = 0;
  let knownSpaceTotal = 0;
  let rateSum = 0;
  let rateCount = 0;

  const features = rows.map((r) => {
    totalSpaces += Number(r.total_spaces || 0);
    if (r.available_spaces !== null && r.available_spaces !== undefined) {
      availableSpaces += Number(r.available_spaces);
      knownSpaceTotal += Number(r.total_spaces || 0);
    }
    if (typeof r.hourly_rate === 'number') {
      rateSum += r.hourly_rate;
      rateCount += 1;
    }

    return {
      type: 'Feature' as const,
      id: r.id as string,
      geometry: {
        type: 'Point' as const,
        coordinates: [Number(r.lng), Number(r.lat)] as [number, number],
      },
      properties: {
        id: r.id,
        source: r.source,
        city: r.city,
        name: r.name,
        address: r.address,
        parking_type: r.parking_type,
        total_spaces: Number(r.total_spaces),
        available_spaces:
          r.available_spaces === null ? null : Number(r.available_spaces),
        ev_spaces: Number(r.ev_spaces || 0),
        disabled_spaces: Number(r.disabled_spaces || 0),
        height_limit_cm:
          r.height_limit_cm === null ? null : Number(r.height_limit_cm),
        hourly_rate: Number(r.hourly_rate || 0),
        max_daily_rate:
          r.max_daily_rate === null ? null : Number(r.max_daily_rate),
        fare_description: r.fare_description,
        service_time: r.service_time,
        is_24h: Boolean(r.is_24h),
        has_ev_charging: Boolean(r.has_ev_charging),
        has_disabled_spots: Boolean(r.has_disabled_spots),
        availability_status: r.availability_status,
        updated_at: new Date(r.updated_at).toISOString(),
        distance_meters:
          r.distance_meters === null ? null : Number(r.distance_meters),
      },
    };
  });

  const occupancyRate =
    knownSpaceTotal > 0
      ? Math.round(((knownSpaceTotal - availableSpaces) / knownSpaceTotal) * 100)
      : null;

  return {
    type: 'FeatureCollection',
    features,
    summary: {
      totalLots: features.length,
      totalSpaces,
      availableSpaces,
      avgHourlyRate: rateCount > 0 ? Math.round(rateSum / rateCount) : 0,
      occupancyRate,
      queryAreaSqKm,
    },
  };
}
