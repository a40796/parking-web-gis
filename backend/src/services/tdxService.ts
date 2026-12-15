import { env, hasTdxCredentials } from '../config/env.js';
import { computeAvailabilityStatus, pool } from '../db/pool.js';
import { simulateAvailabilityTick } from '../db/seed.js';

const TDX_TOKEN_URL =
  'https://tdx.transportdata.tw/auth/realms/TDXConnect/protocol/openid-connect/token';
const TDX_BASE = 'https://tdx.transportdata.tw/api/basic/v1/Parking/OffStreet';
const PAGE_SIZE = 1000;
const MAX_PAGES = 20;

export const TDX_SUPPORTED_CITIES = [
  { code: 'Taipei', label: '台北市' },
  { code: 'NewTaipei', label: '新北市' },
  { code: 'Taoyuan', label: '桃園市' },
  { code: 'Taichung', label: '台中市' },
  { code: 'Tainan', label: '台南市' },
  { code: 'Kaohsiung', label: '高雄市' },
  { code: 'Keelung', label: '基隆市' },
  { code: 'Hsinchu', label: '新竹市' },
  { code: 'HsinchuCounty', label: '新竹縣' },
  { code: 'MiaoliCounty', label: '苗栗縣' },
  { code: 'ChanghuaCounty', label: '彰化縣' },
  { code: 'NantouCounty', label: '南投縣' },
  { code: 'YunlinCounty', label: '雲林縣' },
  { code: 'Chiayi', label: '嘉義市' },
  { code: 'ChiayiCounty', label: '嘉義縣' },
  { code: 'PingtungCounty', label: '屏東縣' },
  { code: 'YilanCounty', label: '宜蘭縣' },
  { code: 'HualienCounty', label: '花蓮縣' },
  { code: 'TaitungCounty', label: '台東縣' },
  { code: 'PenghuCounty', label: '澎湖縣' },
  { code: 'KinmenCounty', label: '金門縣' },
  { code: 'LienchiangCounty', label: '連江縣' },
] as const;

// TDX_CITIES=all means every supported city and county.
if (env.tdxCities.some((c) => c.toLowerCase() === 'all')) {
  env.tdxCities = TDX_SUPPORTED_CITIES.map((c) => c.code);
}

export function isSupportedCity(city: string): boolean {
  return TDX_SUPPORTED_CITIES.some((c) => c.code === city);
}

export interface SyncResult {
  mode: 'tdx' | 'mock' | 'error';
  city: string;
  syncedCount: number;
  message: string;
}

let cachedToken: { token: string; expiresAt: number } | null = null;

async function getTdxAccessToken(): Promise<string> {
  if (cachedToken && Date.now() < cachedToken.expiresAt - 60_000) {
    return cachedToken.token;
  }
  const body = new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: env.tdxClientId,
    client_secret: env.tdxClientSecret,
  });

  const res = await fetch(TDX_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  if (!res.ok) {
    throw new Error(`TDX 驗證失敗 (${res.status})，請檢查 TDX_CLIENT_ID / TDX_CLIENT_SECRET`);
  }
  const json = (await res.json()) as { access_token: string; expires_in: number };
  cachedToken = {
    token: json.access_token,
    expiresAt: Date.now() + (json.expires_in || 3600) * 1000,
  };
  return cachedToken.token;
}

/** Fetch every page of a TDX list endpoint. `listKey` is the wrapper property TDX uses. */
async function fetchTdxList<T>(path: string, listKey: string): Promise<T[]> {
  const token = await getTdxAccessToken();
  const all: T[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const url = `${TDX_BASE}${path}?$format=JSON&$top=${PAGE_SIZE}&$skip=${page * PAGE_SIZE}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}`, 'Accept-Encoding': 'gzip' },
    });
    if (res.status === 401) cachedToken = null;
    if (!res.ok) {
      throw new Error(`TDX ${path} 回應 ${res.status} ${res.statusText}`);
    }
    const json = (await res.json()) as T[] | Record<string, unknown>;
    const items = Array.isArray(json) ? json : ((json[listKey] as T[] | undefined) ?? []);
    all.push(...items);
    if (items.length < PAGE_SIZE) break;
  }
  return all;
}

export function parseHourlyRate(fareDesc?: string): number {
  if (!fareDesc) return 40;
  const match =
    fareDesc.match(/(?:每小時|小時|\/hr|\/時)\s*(\d{2,3})\s*元?/i) ||
    fareDesc.match(/(\d{2,3})\s*元\s*\/\s*(?:小時|時|hr)/i);
  if (match) return Number(match[1]);
  const numMatch = fareDesc.match(/(\d{2,3})元/);
  return numMatch ? Number(numMatch[1]) : 40;
}

function inferParkingType(
  rawType?: number,
  name?: string,
): 'indoor' | 'outdoor' | 'underground' | 'mechanical' {
  const n = name || '';
  if (n.includes('地下') || rawType === 3) return 'underground';
  if (n.includes('機械') || n.includes('塔') || rawType === 4) return 'mechanical';
  if (n.includes('立體') || rawType === 2) return 'indoor';
  return 'outdoor';
}

interface TdxCarPark {
  CarParkID: string;
  CarParkName?: { Zh_tw?: string; En?: string };
  Address?: string;
  CarParkType?: number;
  FareDescription?: string;
  CarParkPosition?: { PositionLon?: number; PositionLat?: number };
  TotalSpaces?: number;
}

interface TdxAvailability {
  CarParkID: string;
  AvailableSpaces?: number;
  TotalSpaces?: number;
  ServiceStatus?: number;
}

function tdxId(city: string, carParkId: string) {
  return `TDX-${city}-${carParkId}`;
}

/** TDX uses negative numbers (e.g. -9) for "no data"; treat those as unknown. */
function cleanAvailable(a?: TdxAvailability): number | null {
  if (!a || a.AvailableSpaces === undefined || a.AvailableSpaces < 0) return null;
  return a.AvailableSpaces;
}

async function fetchAvailabilityMap(city: string): Promise<Map<string, TdxAvailability>> {
  const list = await fetchTdxList<TdxAvailability>(
    `/ParkingAvailability/City/${city}`,
    'ParkingAvailabilities',
  );
  return new Map(list.map((a) => [a.CarParkID, a]));
}

async function logSync(city: string, count: number, status: string, message: string) {
  await pool
    .query(
      `INSERT INTO sync_logs (city, source, synced_count, status, message)
       VALUES ($1, 'tdx', $2, $3, $4)`,
      [city, count, status, message],
    )
    .catch(() => undefined);
}

/**
 * Full sync: car park list (names, positions, fares) plus current availability.
 * Car park info changes rarely, so the scheduler runs this about once a day.
 */
export async function syncCarParks(city: string): Promise<number> {
  const [parks, availMap] = await Promise.all([
    fetchTdxList<TdxCarPark>(`/CarPark/City/${city}`, 'CarParks'),
    fetchAvailabilityMap(city).catch((err) => {
      console.warn(`[TDX] ${city} 即時車位讀取失敗，先只寫入停車場資料：`, err.message);
      return new Map<string, TdxAvailability>();
    }),
  ]);

  const client = await pool.connect();
  let count = 0;
  try {
    await client.query('BEGIN');
    for (const p of parks) {
      const lng = p.CarParkPosition?.PositionLon;
      const lat = p.CarParkPosition?.PositionLat;
      if (!lng || !lat) continue;

      const name = p.CarParkName?.Zh_tw || p.CarParkName?.En || p.CarParkID;
      const avail = availMap.get(p.CarParkID);
      const total = avail?.TotalSpaces ?? p.TotalSpaces ?? 0;
      const available = cleanAvailable(avail);

      await client.query(
        `
        INSERT INTO car_parks (
          id, source, city, name, address, parking_type,
          total_spaces, available_spaces, hourly_rate, fare_description,
          is_24h, availability_status, raw_payload, geom, updated_at
        ) VALUES (
          $1, 'tdx', $2, $3, $4, $5,
          $6, $7, $8, $9,
          true, $10, $11, ST_SetSRID(ST_MakePoint($12, $13), 4326), NOW()
        )
        ON CONFLICT (id) DO UPDATE SET
          name = EXCLUDED.name,
          address = EXCLUDED.address,
          parking_type = EXCLUDED.parking_type,
          total_spaces = CASE WHEN EXCLUDED.total_spaces > 0 THEN EXCLUDED.total_spaces ELSE car_parks.total_spaces END,
          available_spaces = EXCLUDED.available_spaces,
          hourly_rate = EXCLUDED.hourly_rate,
          fare_description = EXCLUDED.fare_description,
          availability_status = EXCLUDED.availability_status,
          raw_payload = EXCLUDED.raw_payload,
          geom = EXCLUDED.geom,
          updated_at = NOW()
        `,
        [
          tdxId(city, p.CarParkID),
          city,
          name,
          p.Address || '',
          inferParkingType(p.CarParkType, name),
          total,
          available,
          parseHourlyRate(p.FareDescription),
          p.FareDescription || '',
          computeAvailabilityStatus(total, available),
          JSON.stringify(p),
          lng,
          lat,
        ],
      );
      count++;
    }

    // Once real data exists for a city, drop the demo rows there so they don't mix in.
    if (count > 0 && !env.keepMockData) {
      await client.query(`DELETE FROM car_parks WHERE source = 'mock' AND city = $1`, [city]);
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
  return count;
}

/** Light sync: only update remaining spaces for car parks already in the database. */
export async function syncAvailability(city: string): Promise<number> {
  const availMap = await fetchAvailabilityMap(city);
  const ids: string[] = [];
  const totals: number[] = [];
  const available: (number | null)[] = [];
  const statuses: string[] = [];
  for (const a of availMap.values()) {
    const avail = cleanAvailable(a);
    const total = a.TotalSpaces ?? 0;
    ids.push(tdxId(city, a.CarParkID));
    totals.push(total);
    available.push(avail);
    statuses.push(computeAvailabilityStatus(total, avail));
  }
  if (ids.length === 0) return 0;

  const res = await pool.query(
    `
    UPDATE car_parks AS c SET
      total_spaces = CASE WHEN u.total > 0 THEN u.total ELSE c.total_spaces END,
      available_spaces = u.available,
      availability_status = CASE
        WHEN u.total > 0 OR u.available IS NULL THEN u.status
        ELSE c.availability_status END,
      updated_at = NOW()
    FROM unnest($1::text[], $2::int[], $3::int[], $4::text[])
      AS u(id, total, available, status)
    WHERE c.id = u.id
    `,
    [ids, totals, available, statuses],
  );
  return res.rowCount ?? 0;
}

/**
 * Sync one city. With TDX keys this pulls real data (full sync if the city has no TDX rows yet,
 * otherwise availability only). Without keys it falls back to the demo simulation.
 */
export async function syncParkingData(
  city = env.tdxCities[0] || 'Taipei',
  opts: { full?: boolean } = {},
): Promise<SyncResult> {
  if (!hasTdxCredentials()) {
    const simulated = await simulateAvailabilityTick();
    return {
      mode: 'mock',
      city,
      syncedCount: simulated,
      message:
        '未設定 TDX API 金鑰，目前是模擬資料。請在 backend/.env 填入 TDX_CLIENT_ID 與 TDX_CLIENT_SECRET。',
    };
  }

  try {
    let count: number;
    let kind: string;
    const existing = await pool.query<{ n: string }>(
      `SELECT COUNT(*)::text AS n FROM car_parks WHERE source = 'tdx' AND city = $1`,
      [city],
    );
    if (opts.full || Number(existing.rows[0]?.n || 0) === 0) {
      count = await syncCarParks(city);
      kind = '停車場與即時車位';
    } else {
      count = await syncAvailability(city);
      kind = '即時車位';
    }
    const message = `已從 TDX 同步 ${city} ${count} 座停車場的${kind}。`;
    await logSync(city, count, 'success', message);
    return { mode: 'tdx', city, syncedCount: count, message };
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'unknown';
    const message = `TDX 同步 ${city} 失敗：${reason}`;
    console.error('[TDX]', message);
    await logSync(city, 0, 'error', message);
    return { mode: 'error', city, syncedCount: 0, message };
  }
}

export async function getLastSync(): Promise<{
  city: string;
  status: string;
  message: string;
  syncedAt: string;
} | null> {
  const { rows } = await pool.query(
    `SELECT city, status, message, synced_at AS "syncedAt"
     FROM sync_logs WHERE source = 'tdx' ORDER BY synced_at DESC LIMIT 1`,
  );
  return rows[0] ?? null;
}
