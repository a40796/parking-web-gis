import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../db/pool.js', () => ({
  pool: { query: vi.fn().mockResolvedValue({ rows: [] }) },
  computeAvailabilityStatus: vi.fn(),
}));

const { buildQueryVariants, searchLocations, geocodeTiming } = await import('./geocodeService.js');

describe('buildQueryVariants', () => {
  it('adds city prefixes for a bare Chinese place name', () => {
    expect(buildQueryVariants(' 兒童美術館 ')).toEqual([
      '兒童美術館',
      '臺北市兒童美術館',
      '台北市兒童美術館',
      '新北市兒童美術館',
    ]);
  });

  it('swaps 台/臺 and skips prefixes when a city is already named', () => {
    expect(buildQueryVariants('台北101')).toEqual(['台北101', '臺北101']);
  });

  it('leaves non-Chinese queries alone', () => {
    expect(buildQueryVariants('Taipei 101')).toEqual(['Taipei 101']);
  });
});

describe('searchLocations', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('uses Photon results and retries Nominatim with a city prefix', async () => {
    geocodeTiming.nominatimGapMs = 0;
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        calls.push(decodeURIComponent(url));
        if (url.includes('photon')) {
          return new Response(
            JSON.stringify({
              features: [
                {
                  geometry: { coordinates: [121.53, 25.11] },
                  properties: { name: '臺北市兒童美術館', city: '臺北市', countrycode: 'TW' },
                },
                {
                  geometry: { coordinates: [139.7, 35.6] },
                  properties: { name: '子ども美術館', countrycode: 'JP' },
                },
              ],
            }),
          );
        }
        return new Response('[]');
      }),
    );

    const results = await searchLocations('兒童美術館');
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ lat: 25.11, lng: 121.53 });
    expect(results[0].displayName).toContain('臺北市兒童美術館');
    // Photon found it, so no extra Nominatim variant calls are made
    expect(calls.filter((u) => u.includes('nominatim'))).toHaveLength(1);
  });

  it('falls back to Nominatim variants when the first pass finds nothing', async () => {
    geocodeTiming.nominatimGapMs = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const u = decodeURIComponent(url);
        if (u.includes('nominatim') && u.includes('q=臺北市兒童美術館')) {
          return new Response(
            JSON.stringify([{ display_name: '臺北市兒童美術館, 士林區', lat: '25.11', lon: '121.53' }]),
          );
        }
        return new Response(u.includes('photon') ? '{"features":[]}' : '[]');
      }),
    );
    const results = await searchLocations('兒童美術館');
    expect(results.map((r) => r.displayName)).toEqual(['臺北市兒童美術館, 士林區']);
  });
});
