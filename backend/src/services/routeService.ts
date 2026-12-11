import type { GeoJsonLineString } from '../types/geojson.js';

export interface RouteLegResult {
  mode: 'driving' | 'walking';
  distanceMeters: number;
  durationMinutes: number;
  geometry: GeoJsonLineString;
  fallback: boolean;
}

export interface DualRoutePlan {
  driveLeg: RouteLegResult;
  walkLeg: RouteLegResult | null;
  totalDurationMinutes: number;
  totalDistanceMeters: number;
}

function haversineMeters(
  a: [number, number],
  b: [number, number],
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(b[1] - a[1]);
  const dLng = toRad(b[0] - a[0]);
  const lat1 = toRad(a[1]);
  const lat2 = toRad(b[1]);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}

export function buildFallbackLeg(
  from: [number, number],
  to: [number, number],
  mode: 'driving' | 'walking',
): RouteLegResult {
  const straight = haversineMeters(from, to);
  // Road/sidewalk factor ~1.28x straight line
  const dist = Math.round(straight * 1.28);
  const speedMetersPerMin = mode === 'driving' ? 450 : 75;
  const durationMinutes = Math.max(1, Math.round(dist / speedMetersPerMin));

  return {
    mode,
    distanceMeters: dist,
    durationMinutes,
    geometry: {
      type: 'LineString',
      coordinates: [from, to],
    },
    fallback: true,
  };
}

async function fetchOsrmLeg(
  from: [number, number],
  to: [number, number],
  mode: 'driving' | 'walking',
): Promise<RouteLegResult> {
  const profile = mode === 'driving' ? 'driving' : 'foot';
  const url = `https://router.project-osrm.org/route/v1/${profile}/${from[0]},${from[1]};${to[0]},${to[1]}?overview=full&geometries=geojson`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      return buildFallbackLeg(from, to, mode);
    }
    const json = (await res.json()) as {
      code?: string;
      routes?: Array<{
        distance: number;
        duration: number;
        geometry: GeoJsonLineString;
      }>;
    };
    const route = json.routes?.[0];
    if (!route || json.code !== 'Ok') {
      return buildFallbackLeg(from, to, mode);
    }
    // OSRM public foot profile sometimes returns driving speed if foot server unavailable;
    // normalize walking duration cleanly at ~4.5 km/h if obviously too fast.
    const dist = Math.round(route.distance);
    let mins = Math.max(1, Math.round(route.duration / 60));
    if (mode === 'walking' && dist > 150 && mins < dist / 95) {
      mins = Math.max(1, Math.round(dist / 75));
    }
    return {
      mode,
      distanceMeters: dist,
      durationMinutes: mins,
      geometry: route.geometry,
      fallback: false,
    };
  } catch {
    return buildFallbackLeg(from, to, mode);
  } finally {
    clearTimeout(timeout);
  }
}

export async function planDualRoute(params: {
  origin: [number, number];
  parking: [number, number];
  destination?: [number, number];
}): Promise<DualRoutePlan> {
  const [driveLeg, walkLeg] = await Promise.all([
    fetchOsrmLeg(params.origin, params.parking, 'driving'),
    params.destination
      ? fetchOsrmLeg(params.parking, params.destination, 'walking')
      : Promise.resolve(null),
  ]);

  return {
    driveLeg,
    walkLeg,
    totalDurationMinutes:
      driveLeg.durationMinutes + (walkLeg?.durationMinutes ?? 0),
    totalDistanceMeters:
      driveLeg.distanceMeters + (walkLeg?.distanceMeters ?? 0),
  };
}
