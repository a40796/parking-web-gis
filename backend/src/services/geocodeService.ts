import { computeAvailabilityStatus, pool } from '../db/pool.js';
import { interpretQuery } from './aiQueryService.js';
import { isGooglePlacesEnabled, searchGooglePlaces } from './googlePlacesService.js';

export interface GeocodeCandidate {
  displayName: string;
  lat: number;
  lng: number;
  type: string;
}

const USER_AGENT = 'ParkGIS-WebApp/1.0 (https://parking.kansoapp.org)';
// Taipei / New Taipei bias box: minLng, maxLat, maxLng, minLat (Nominatim viewbox order)
const TAIPEI_VIEWBOX = '121.40,25.21,121.67,24.95';
export const geocodeTiming = { nominatimGapMs: 1000 };
export interface LatLng {
  lat: number;
  lng: number;
}
const TAIPEI_CENTER: LatLng = { lat: 25.04, lng: 121.53 };

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];

function distanceKm(a: LatLng, b: LatLng): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/**
 * Put places near the map first: same metro area (< 40 km), then the rest of Taiwan by distance.
 * Inside the metro band the providers' own relevance order is kept.
 */
export function rankByDistance(list: GeocodeCandidate[], near: LatLng): GeocodeCandidate[] {
  return list
    .map((c, i) => ({ c, i, d: distanceKm(near, c) }))
    .sort((x, y) => {
      const bx = x.d < 40 ? 0 : 1;
      const by = y.d < 40 ? 0 : 1;
      if (bx !== by) return bx - by;
      return bx === 0 ? x.i - y.i : x.d - y.d;
    })
    .map((x) => x.c);
}
const TW_BOUNDS = { minLat: 21.8, maxLat: 26.5, minLng: 118.0, maxLng: 122.2 };
const CITY_PATTERN = /(台|臺)(北|中|南|東)|新北|桃園|新竹|苗栗|彰化|南投|雲林|嘉義|屏東|宜蘭|花蓮|高雄|基隆|澎湖|金門|連江/;

/**
 * Nominatim tokenizes CJK text as whole words, so a partial name such as
 * 「兒童美術館」 does not match the OSM name 「臺北市兒童美術館」, and 台/臺 are
 * treated as different characters. Build a few query variants to cover that.
 */
export function buildQueryVariants(query: string): string[] {
  const q = query.trim().replace(/\s+/g, ' ');
  if (!q) return [];
  const variants = [q];
  if (q.includes('台')) variants.push(q.replace(/台/g, '臺'));
  if (q.includes('臺')) variants.push(q.replace(/臺/g, '台'));
  if (/[\u4e00-\u9fff]/.test(q) && !CITY_PATTERN.test(q) && !/[區鄉鎮縣]/.test(q) && !/\s/.test(q)) {
    variants.push(`臺北市${q}`, `台北市${q}`, `新北市${q}`);
  }
  return [...new Set(variants)];
}

function inTaiwan(lat: number, lng: number): boolean {
  return (
    lat >= TW_BOUNDS.minLat &&
    lat <= TW_BOUNDS.maxLat &&
    lng >= TW_BOUNDS.minLng &&
    lng <= TW_BOUNDS.maxLng
  );
}

async function fetchJson(url: string, timeoutMs = 6000): Promise<unknown> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': USER_AGENT, 'Accept-Language': 'zh-TW,zh,en' },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function searchNominatim(q: string): Promise<GeocodeCandidate[]> {
  const url =
    'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&countrycodes=tw' +
    `&accept-language=zh-TW,en&viewbox=${TAIPEI_VIEWBOX}&q=${encodeURIComponent(q)}`;
  const data = (await fetchJson(url)) as Array<{
    display_name: string;
    lat: string;
    lon: string;
    type?: string;
  }> | null;
  if (!Array.isArray(data)) return [];
  return data.map((item) => ({
    displayName: item.display_name,
    lat: Number(item.lat),
    lng: Number(item.lon),
    type: item.type || 'place',
  }));
}

/** Photon (OSM data, Elasticsearch) matches partial CJK names that Nominatim misses. */
async function searchPhoton(q: string, near: LatLng = TAIPEI_CENTER): Promise<GeocodeCandidate[]> {
  const url =
    `https://photon.komoot.io/api/?limit=10&lang=default&lat=${near.lat}&lon=${near.lng}` +
    `&q=${encodeURIComponent(q)}`;
  const data = (await fetchJson(url)) as {
    features?: Array<{
      geometry?: { coordinates?: [number, number] };
      properties?: Record<string, string | undefined>;
    }>;
  } | null;
  const features = data?.features ?? [];
  const out: GeocodeCandidate[] = [];
  for (const f of features) {
    const coords = f.geometry?.coordinates;
    const p = f.properties ?? {};
    if (!coords) continue;
    const [lng, lat] = coords;
    if (p.countrycode && p.countrycode.toUpperCase() !== 'TW') continue;
    if (!inTaiwan(lat, lng)) continue;
    const parts = [p.name, p.street && `${p.street}${p.housenumber ?? ''}`, p.district, p.city, p.state]
      .filter((x): x is string => Boolean(x));
    out.push({
      displayName: [...new Set(parts)].join(', ') || q,
      lat,
      lng,
      type: p.osm_value || 'place',
    });
  }
  return out;
}

/** Car parks in our own database whose name or address contains the query. */
async function searchLocalParks(q: string): Promise<GeocodeCandidate[]> {
  try {
    const like = `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
    const { rows } = await pool.query<{ name: string; address: string | null; lat: number; lng: number }>(
      `SELECT name, address, ST_Y(geom) AS lat, ST_X(geom) AS lng
         FROM car_parks
        WHERE name ILIKE $1 OR address ILIKE $1
        LIMIT 4`,
      [like],
    );
    return rows.map((r) => ({
      displayName: r.address ? `${r.name}, ${r.address}` : r.name,
      lat: Number(r.lat),
      lng: Number(r.lng),
      type: 'parking',
    }));
  } catch {
    return [];
  }
}

function dedupe(list: GeocodeCandidate[], limit = 8): GeocodeCandidate[] {
  const seen = new Set<string>();
  const out: GeocodeCandidate[] = [];
  for (const c of list) {
    if (!Number.isFinite(c.lat) || !Number.isFinite(c.lng)) continue;
    // ~100 m grid so the same place from two providers shows once
    const key = `${c.lat.toFixed(3)},${c.lng.toFixed(3)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(c);
    if (out.length >= limit) break;
  }
  return out;
}


/** Nominatim structured search: street + district, which works where free text doesn't. */
async function searchNominatimStructured(street: string, area: string): Promise<GeocodeCandidate[]> {
  const url =
    'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&countrycodes=tw&accept-language=zh-TW,en' +
    `&street=${encodeURIComponent(street)}&city=${encodeURIComponent(area)}`;
  const data = (await fetchJson(url)) as Array<{ display_name: string; lat: string; lon: string; type?: string }> | null;
  if (!Array.isArray(data)) return [];
  return data.map((item) => ({
    displayName: item.display_name,
    lat: Number(item.lat),
    lng: Number(item.lon),
    type: item.type || 'road',
  }));
}

/**
 * 「中壢 兒童美術館」: a leading area name, then the place. OSM names rarely contain the
 * district (the museum is 「桃園市兒童美術館」 in 中壢區), so the pair is searched as
 * "place, near area" instead of as one string.
 */
export function splitAreaQuery(query: string): { area: string; place: string } | null {
  const q = query.trim();
  const parts = q.split(/\s+/);
  if (parts.length >= 2) {
    const [area, ...rest] = parts;
    const place = rest.join(' ');
    // Area must look like a Chinese place name (2–6 chars) and the place must be non-trivial.
    if (/^[\u4e00-\u9fff]{2,6}$/.test(area) && place.length >= 2) return { area, place };
    return null;
  }
  // 「中壢區民權路四段」: a district (區/鄉/鎮) glued to the rest. Cities (市) are left alone,
  // because names like 台北市立美術館 would split wrongly.
  const m = q.match(/^([\u4e00-\u9fff]{1,3}[區鄉鎮])([\u4e00-\u9fff0-9].+)$/);
  if (m && !CITY_PATTERN.test(m[1])) return { area: m[1], place: m[2] };
  return null;
}

/** Where an area name like 中壢 / 中壢區 / 桃園 is, and which city or county it belongs to. */
async function resolveArea(area: string): Promise<{ center: LatLng; city: string } | null> {
  const tries = /[區鄉鎮市縣]$/.test(area) ? [area] : [`${area}區`, `${area}市`, area];
  for (const t of tries) {
    const url =
      `https://photon.komoot.io/api/?limit=3&lang=default&lat=${TAIPEI_CENTER.lat}&lon=${TAIPEI_CENTER.lng}` +
      `&q=${encodeURIComponent(t)}`;
    const data = (await fetchJson(url)) as {
      features?: Array<{ geometry?: { coordinates?: [number, number] }; properties?: Record<string, string | undefined> }>;
    } | null;
    for (const f of data?.features ?? []) {
      const c = f.geometry?.coordinates;
      const p = f.properties ?? {};
      if (!c || !inTaiwan(c[1], c[0])) continue;
      // Photon puts the parent municipality in city/state/county depending on the place.
      const city = [p.city, p.county, p.state].find((v) => v && v !== p.name && /[市縣]$/.test(v)) ?? '';
      return { center: { lat: c[1], lng: c[0] }, city };
    }
  }
  const hit = (await searchNominatim(area))[0];
  if (!hit) return null;
  const city = hit.displayName.split(/,\s*/).find((part) => /[市縣]$/.test(part) && part !== area) ?? '';
  return { center: { lat: hit.lat, lng: hit.lng }, city };
}

/** Overpass name search around a point: finds partial CJK names that geocoders miss. */
async function searchOverpassByName(name: string, near: LatLng, radiusDeg = 0.12): Promise<GeocodeCandidate[]> {
  // Drop regex/QL special characters (place names don't need them), then accept 台 or 臺.
  const pattern = name.replace(/[.*+?^${}()|[\]\\"]/g, '').trim().replace(/[臺台]/g, '[臺台]');
  if (pattern.length < 2) return [];
  const bbox = [near.lat - radiusDeg, near.lng - radiusDeg, near.lat + radiusDeg, near.lng + radiusDeg]
    .map((v) => v.toFixed(4))
    .join(',');
  const query = `[out:json][timeout:10];nwr["name"~"${pattern}"](${bbox});out center tags 15;`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    // The main Overpass server is often "at capacity" (502); ask a mirror at the same time
    // and use whichever answers with JSON first.
    const ask = async (endpoint: string) => {
      const res = await fetch(endpoint, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': USER_AGENT },
        body: `data=${encodeURIComponent(query)}`,
      });
      if (!res.ok) throw new Error(`${new URL(endpoint).host} HTTP ${res.status}`);
      return (await res.json()) as unknown;
    };
    const json = (await Promise.any(OVERPASS_ENDPOINTS.map(ask)).catch((err: unknown) => {
      const reasons = err instanceof AggregateError ? err.errors.map((e) => String(e?.message ?? e)) : [String(err)];
      console.warn('[geocode] Overpass name search failed:', reasons.join('; '));
      return {};
    })) as {
      elements?: Array<{ lat?: number; lon?: number; center?: { lat: number; lon: number }; tags?: Record<string, string> }>;
    };
    const out: GeocodeCandidate[] = [];
    for (const el of json.elements ?? []) {
      const lat = el.lat ?? el.center?.lat;
      const lng = el.lon ?? el.center?.lon;
      const tags = el.tags ?? {};
      if (lat === undefined || lng === undefined || !tags.name) continue;
      // Skip construction sites and bare outlines without a purpose.
      const type = tags.tourism || tags.amenity || tags.leisure || tags.shop || tags.building || '';
      if (!type) continue;
      const addr =
        tags['addr:full'] ||
        [tags['addr:city'], tags['addr:district'], tags['addr:street'], tags['addr:housenumber'] && `${tags['addr:housenumber']}號`]
          .filter(Boolean)
          .join('');
      out.push({ displayName: addr ? `${tags.name}, ${addr}` : tags.name, lat, lng, type });
    }
    controller.abort(); // stop the slower mirror
    // Main attractions (museums, etc.) before buildings and parks that merely share a word.
    const weight = (c: GeocodeCandidate) =>
      ['museum', 'gallery', 'attraction', 'arts_centre', 'library', 'theatre'].includes(c.type) ? 0 : 1;
    return out.sort((a, b) => weight(a) - weight(b));
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

export async function searchLocations(query: string, near: LatLng = TAIPEI_CENTER): Promise<GeocodeCandidate[]> {
  const variants = buildQueryVariants(query);
  if (variants.length === 0) return [];
  const [q] = variants;
  let center = inTaiwan(near.lat, near.lng) ? near : TAIPEI_CENTER;

  // 「中壢 兒童美術館」: search the place around the named area.
  const split = splitAreaQuery(q);
  if (split) {
    const area = await resolveArea(split.area);
    if (area && inTaiwan(area.center.lat, area.center.lng)) {
      const areaCenter = area.center;
      center = areaCenter;
      // The user named the area, so closest to it first.
      const nearbyOnly = (list: GeocodeCandidate[]) =>
        list
          .map((c) => ({ c, d: distanceKm(areaCenter, c) }))
          .filter((x) => x.d < 25)
          .sort((a, b) => a.d - b.d)
          .map((x) => x.c);
      const isRoad = /[路街道段巷弄號]/.test(split.place);
      // OSM names usually carry the city, not the district: 中壢 兒童美術館 → 桃園市兒童美術館.
      const withCity = area.city && !split.place.startsWith(area.city) ? `${area.city}${split.place}` : '';
      const [structured, photon, photonCity, nominatimCity] = await Promise.all([
        isRoad ? searchNominatimStructured(split.place, split.area) : Promise.resolve([]),
        searchPhoton(split.place, areaCenter),
        withCity ? searchPhoton(withCity, areaCenter) : Promise.resolve([]),
        withCity && !isRoad ? searchNominatim(withCity) : Promise.resolve([]),
      ]);
      let nearby = nearbyOnly([...structured, ...nominatimCity, ...photonCity, ...photon]);
      // Slow and often busy, so only when the quick lookups found nothing.
      if (nearby.length === 0 && !isRoad) nearby = nearbyOnly(await searchOverpassByName(split.place, areaCenter));
      if (nearby.length > 0) return dedupe(nearby);
    }
  }

  // Optional AI step: the self-hosted LLM turns free-form text into a precise place name.
  const ai = await interpretQuery(q);
  const primary = ai?.searchText || q;
  const aiExtras = ai ? [...ai.alternatives, q].filter((v) => v !== primary) : [];

  const local = searchLocalParks(q);
  const finish = async (found: GeocodeCandidate[]) =>
    dedupe(rankByDistance([...found, ...(await local)], center));

  if (isGooglePlacesEnabled()) {
    let results = await searchGooglePlaces(primary);
    for (const v of aiExtras) {
      if (results.length > 0) break;
      results = await searchGooglePlaces(v);
    }
    if (results.length > 0) return finish(results);
    // Google found nothing or failed: fall through to the free providers.
  }

  // Photon has no strict rate limit, so ask it about the AI rewrite and the raw text together.
  const photonQueries = [...new Set([primary, ...(ai ? [q] : [])])];
  const [nominatim, ...photonLists] = await Promise.all([
    searchNominatim(primary),
    ...photonQueries.map((pq) => searchPhoton(pq, center)),
  ]);
  let results = [...nominatim, ...photonLists.flat()];

  // Nominatim needs the full OSM name for CJK; retry with variants only if nothing was found.
  // Sequential on purpose: Nominatim's usage policy allows ~1 request per second.
  const retries = [...new Set([...aiExtras, ...variants.slice(1)])].filter((v) => v !== primary);
  for (const v of retries) {
    if (results.length > 0) break;
    await new Promise((r) => setTimeout(r, geocodeTiming.nominatimGapMs));
    results = await searchNominatim(v);
  }

  // Last resort: a name search around the map center catches partial names geocoders miss.
  if (results.length === 0) {
    results = await searchOverpassByName(q, center);
  }

  return finish(results);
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
