import { env, hasTdxCredentials } from '../config/env.js';
import { isSupportedCity, syncParkingData } from './tdxService.js';

let running = false;
let lastFullSync = 0;
/** Cities whose last full sync found no car parks; skipped until the next full sync. */
const emptyCities = new Set<string>();

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function runOnce() {
  if (running) return;
  running = true;
  try {
    const full = Date.now() - lastFullSync >= env.tdxFullSyncHours * 3600_000;
    if (full) emptyCities.clear();
    let first = true;
    for (const city of env.tdxCities) {
      if (!full && emptyCities.has(city)) continue;
      if (!first) await sleep(env.tdxCityDelayMs);
      first = false;
      const result = await syncParkingData(city, { full });
      if (full && result.mode === 'tdx' && result.syncedCount === 0) emptyCities.add(city);
      console.log(`[TDX sync] ${result.message}`);
    }
    if (full) lastFullSync = Date.now();
  } finally {
    running = false;
  }
}

/** Keeps TDX data fresh in the background. Does nothing without TDX keys. */
export function startTdxScheduler(): void {
  if (!hasTdxCredentials()) {
    console.log('[TDX sync] 未設定 TDX 金鑰，使用模擬資料。');
    return;
  }
  const bad = env.tdxCities.filter((c) => !isSupportedCity(c));
  if (bad.length > 0) {
    console.warn(`[TDX sync] 不支援的城市代碼會被略過：${bad.join(', ')}`);
    env.tdxCities = env.tdxCities.filter(isSupportedCity);
  }
  console.log(
    `[TDX sync] 每 ${env.tdxSyncIntervalSeconds} 秒更新 ${env.tdxCities.join(', ')} 的即時車位。`,
  );
  void runOnce();
  setInterval(() => void runOnce(), env.tdxSyncIntervalSeconds * 1000).unref();
}
