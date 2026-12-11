import { computeAvailabilityStatus, pool } from '../db/pool.js';

export interface GeocodeCandidate {
  displayName: string;
  lat: number;
  lng: number;
  type: string;
}

export async function searchLocations(query: string): Promise<GeocodeCandidate[]> {
  const q = query.trim();
  if (!q) return [];

  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&accept-language=zh-TW,en&q=${encodeURIComponent(q)}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);

  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'ParkGIS-WebApp/1.0 (https://localhost:9000)',
      },
    });
    if (!res.ok) return [];
    const data = (await res.json()) as Array<{
      display_name: string;
      lat: string;
      lon: string;
      type?: string;
    }>;

    return data.map((item) => ({
      displayName: item.display_name,
      lat: Number(item.lat),
      lng: Number(item.lon),
      type: item.type || 'place',
    }));
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

export async function discoverOsmParkingInBbox(bbox: [number, number, number, number]): Promise<{
  discoveredCount: number;
  message: string;
}> {
  const [minLng, minLat, maxLng, maxLat] = bbox;
  // Clamp bbox span to prevent huge Overpass queries
  if (Math.abs(maxLng - minLng) > 0.25 || Math.abs(maxLat - minLat) > 0.25) {
    return {
      discoveredCount: 0,
      message: '請先放大地圖至較小範圍（約市區尺度）再探索 OSM 停車場。',
    };
  }

  const overpassQuery = `[out:json][timeout:10];(node["amenity"="parking"](${minLat},${minLng},${maxLat},${maxLng});way["amenity"="parking"](${minLat},${minLng},${maxLat},${maxLng}););out center 80;`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `data=${encodeURIComponent(overpassQuery)}`,
    });
    if (!res.ok) {
      throw new Error(`Overpass API returned ${res.status}`);
    }
    const json = (await res.json()) as {
      elements?: Array<{
        type: 'node' | 'way';
        id: number;
        lat?: number;
        lon?: number;
        center?: { lat: number; lon: number };
        tags?: Record<string, string>;
      }>;
    };

    const elements = json.elements ?? [];
    let count = 0;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      for (const el of elements) {
        const lat = el.lat ?? el.center?.lat;
        const lng = el.lon ?? el.center?.lon;
        if (lat === undefined || lng === undefined) continue;

        const tags = el.tags || {};
        const name = tags.name || tags['name:zh'] || `OSM 停車場 #${el.id}`;
        const capacity = Number(tags.capacity) > 0 ? Number(tags.capacity) : 80;
        const available = Math.floor(capacity * (0.25 + ((el.id % 55) / 100)));
        const parkingType =
          tags.parking === 'underground'
            ? 'underground'
            : tags.parking === 'multi-storey'
              ? 'indoor'
              : 'outdoor';
        const feeKnown = tags.fee === 'no' ? 0 : 30;
        const hasDisabled = Number(tags['capacity:disabled'] || 0) > 0;
        const id = `OSM-${el.type}-${el.id}`;
        const status = computeAvailabilityStatus(capacity, available);

        await client.query(
          `
          INSERT INTO car_parks (
            id, source, city, name, address, parking_type,
            total_spaces, available_spaces, disabled_spaces,
            hourly_rate, fare_description, is_24h, has_disabled_spots,
            availability_status, raw_payload, geom, updated_at
          ) VALUES (
            $1, 'osm', 'OSM', $2, $3, $4,
            $5, $6, $7,
            $8, $9, true, $10,
            $11, $12, ST_SetSRID(ST_MakePoint($13, $14), 4326), NOW()
          )
          ON CONFLICT (id) DO NOTHING
          `,
          [
            id,
            name,
            tags['addr:full'] || tags['addr:street'] || 'OpenStreetMap 圖資點位',
            parkingType,
            capacity,
            available,
            Number(tags['capacity:disabled'] || 0),
            feeKnown,
            tags.fee === 'no' ? '免費停車（OSM 標註）' : '依現場收費標準（OSM 圖資估算）',
            hasDisabled,
            status,
            JSON.stringify(tags),
            lng,
            lat,
          ],
        );
        count++;
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }

    return {
      discoveredCount: count,
      message: `已從 OpenStreetMap 匯入此區域 ${count} 筆停車場圖資。`,
    };
  } catch (err) {
    return {
      discoveredCount: 0,
      message: `OSM 探索暫時無法連線 (${err instanceof Error ? err.message : 'timeout'})。`,
    };
  } finally {
    clearTimeout(timeout);
  }
}
