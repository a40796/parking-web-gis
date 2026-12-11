import { env, hasTdxCredentials } from '../config/env.js';
import { computeAvailabilityStatus, pool } from '../db/pool.js';
import { simulateAvailabilityTick } from '../db/seed.js';

const TDX_TOKEN_URL =
  'https://tdx.transportdata.tw/auth/realms/TDXConnect/protocol/openid-connect/token';
const TDX_BASE = 'https://tdx.transportdata.tw/api/basic/v1/Parking/OffStreet';

export const TDX_SUPPORTED_CITIES = [
  { code: 'Taipei', label: '台北市' },
  { code: 'NewTaipei', label: '新北市' },
  { code: 'Taoyuan', label: '桃園市' },
  { code: 'Taichung', label: '台中市' },
  { code: 'Tainan', label: '台南市' },
  { code: 'Kaohsiung', label: '高雄市' },
  { code: 'Keelung', label: '基隆市' },
  { code: 'Hsinchu', label: '新竹市' },
  { code: 'HualienCounty', label: '花蓮縣' },
] as const;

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
    throw new Error(`TDX auth failed: ${res.status} ${res.statusText}`);
  }
  const json = (await res.json()) as {
    access_token: string;
    expires_in: number;
  };
  cachedToken = {
    token: json.access_token,
    expiresAt: Date.now() + (json.expires_in || 3600) * 1000,
  };
  return cachedToken.token;
}

function parseHourlyRate(fareDesc?: string): number {
  if (!fareDesc) return 40;
  const match = fareDesc.match(/(?:每小時|小時|\/hr|\/時)\s*(\d{2,3})\s*元?/i)
    || fareDesc.match(/(\d{2,3})\s*元\s*\/\s*(?:小時|時|hr)/i);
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
}

export async function syncParkingData(city = 'Taipei'): Promise<{
  mode: 'tdx' | 'mock';
  city: string;
  syncedCount: number;
  message: string;
}> {
  if (!hasTdxCredentials()) {
    const simulated = await simulateAvailabilityTick();
    return {
      mode: 'mock',
      city,
      syncedCount: simulated,
      message:
        '未設定 TDX API 金鑰，已自動執行模擬即時車位更新（設定 backend/.env 可切換為 TDX 即時資料）。',
    };
  }

  try {
    const token = await getTdxAccessToken();
    const headers = { Authorization: `Bearer ${token}` };

    const [parkRes, availRes] = await Promise.all([
      fetch(`${TDX_BASE}/CarPark/City/${city}?$top=300&$format=JSON`, { headers }),
      fetch(`${TDX_BASE}/ParkingAvailability/City/${city}?$top=300&$format=JSON`, {
        headers,
      }),
    ]);

    if (!parkRes.ok) {
      throw new Error(`TDX CarPark API error: ${parkRes.status}`);
    }

    const parkJson = (await parkRes.json()) as
      | TdxCarPark[]
      | { CarParks?: TdxCarPark[] };
    const parks: TdxCarPark[] = Array.isArray(parkJson)
      ? parkJson
      : parkJson.CarParks ?? [];

    const availMap = new Map<string, TdxAvailability>();
    if (availRes.ok) {
      const availJson = (await availRes.json()) as
        | TdxAvailability[]
        | { ParkingAvailabilities?: TdxAvailability[] };
      const list = Array.isArray(availJson)
        ? availJson
        : availJson.ParkingAvailabilities ?? [];
      for (const a of list) {
        availMap.set(a.CarParkID, a);
      }
    }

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
        const total = avail?.TotalSpaces ?? p.TotalSpaces ?? 100;
        const available =
          avail?.AvailableSpaces !== undefined && avail.AvailableSpaces >= 0
            ? avail.AvailableSpaces
            : null;
        const status = computeAvailabilityStatus(total, available);
        const hourlyRate = parseHourlyRate(p.FareDescription);
        const parkingType = inferParkingType(p.CarParkType, name);
        const id = `TDX-${city}-${p.CarParkID}`;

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
            total_spaces = EXCLUDED.total_spaces,
            available_spaces = COALESCE(EXCLUDED.available_spaces, car_parks.available_spaces),
            hourly_rate = EXCLUDED.hourly_rate,
            fare_description = EXCLUDED.fare_description,
            availability_status = EXCLUDED.availability_status,
            raw_payload = EXCLUDED.raw_payload,
            geom = EXCLUDED.geom,
            updated_at = NOW()
          `,
          [
            id,
            city,
            name,
            p.Address || '',
            parkingType,
            total,
            available,
            hourlyRate,
            p.FareDescription || '',
            status,
            JSON.stringify(p),
            lng,
            lat,
          ],
        );
        count++;
      }

      await client.query(
        `INSERT INTO sync_logs (city, source, synced_count, status, message)
         VALUES ($1, 'tdx', $2, 'success', 'Synced from TDX API')`,
        [city, count],
      );
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }

    return {
      mode: 'tdx',
      city,
      syncedCount: count,
      message: `已成功從 TDX 同步 ${city} 共 ${count} 座停車場即時資料。`,
    };
  } catch (err) {
    const simulated = await simulateAvailabilityTick();
    return {
      mode: 'mock',
      city,
      syncedCount: simulated,
      message: `TDX 連線失敗 (${err instanceof Error ? err.message : 'unknown'})，已改用模擬資料更新。`,
    };
  }
}
