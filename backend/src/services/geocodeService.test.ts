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

describe('rankByDistance', async () => {
  const { rankByDistance } = await import('./geocodeService.js');
  it('puts places near the map first and keeps provider order inside the metro area', () => {
    const tainan = { displayName: 'A9倉庫（兒童美術館）, 臺南市', lat: 22.99, lng: 120.2, type: 'building' };
    const taipeiA = { displayName: '台北A', lat: 25.11, lng: 121.53, type: 'museum' };
    const taipeiB = { displayName: '台北B', lat: 25.03, lng: 121.56, type: 'museum' };
    const china = { displayName: '美术馆, 柳州市', lat: 24.38, lng: 109.39, type: 'gallery' };
    const ranked = rankByDistance([china, tainan, taipeiA, taipeiB], { lat: 25.04, lng: 121.53 });
    expect(ranked.map((r) => r.displayName)).toEqual(['台北A', '台北B', tainan.displayName, china.displayName]);
  });
});

describe('area + place queries', async () => {
  const { splitAreaQuery, searchLocations } = await import('./geocodeService.js');
  afterEach(() => vi.unstubAllGlobals());

  it('splits a leading area name', () => {
    expect(splitAreaQuery('中壢 兒童美術館')).toEqual({ area: '中壢', place: '兒童美術館' });
    expect(splitAreaQuery('中壢區民權路四段')).toEqual({ area: '中壢區', place: '民權路四段' });
    expect(splitAreaQuery('台北市立美術館')).toBeNull();
    expect(splitAreaQuery('兒童美術館')).toBeNull();
    expect(splitAreaQuery('Taipei 101')).toBeNull();
  });

  it('finds 「中壢 兒童美術館」 via Overpass around 中壢', async () => {
    const overpassBodies: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        const u = decodeURIComponent(url);
        if (u.includes('overpass')) {
          overpassBodies.push(decodeURIComponent(String(init?.body)));
          return new Response(
            JSON.stringify({
              elements: [
                { type: 'way', center: { lat: 25.004, lon: 121.207 }, tags: { name: '桃園市立美術館建築工程' } },
                {
                  type: 'way',
                  center: { lat: 25.00533, lon: 121.20626 },
                  tags: {
                    name: '桃園市兒童美術館',
                    tourism: 'museum',
                    'addr:full': '桃園市中壢區高鐵南路二段90號',
                  },
                },
              ],
            }),
          );
        }
        if (u.includes('photon') && u.includes('q=中壢區')) {
          return new Response(
            JSON.stringify({
              // No city here, so the 「city + place」 lookup is skipped and Overpass is used.
              features: [{ geometry: { coordinates: [121.22, 24.96] }, properties: { name: '中壢區', countrycode: 'TW' } }],
            }),
          );
        }
        return new Response(u.includes('photon') ? '{"features":[]}' : '[]');
      }),
    );
    const results = await searchLocations('中壢 兒童美術館');
    expect(results[0]).toMatchObject({ displayName: '桃園市兒童美術館, 桃園市中壢區高鐵南路二段90號', type: 'museum' });
    // The construction site without a purpose tag is dropped
    expect(results.some((r) => r.displayName.includes('建築工程'))).toBe(false);
    expect(overpassBodies[0]).toContain('nwr["name"~"兒童美術館"]');
  });
});

describe('district + road', async () => {
  const { searchLocations, buildQueryVariants } = await import('./geocodeService.js');
  afterEach(() => vi.unstubAllGlobals());

  it('does not prefix Taipei onto a query that names a district', () => {
    expect(buildQueryVariants('中壢區民權路四段')).toEqual(['中壢區民權路四段']);
  });

  it('uses Nominatim structured search near the district and ignores Taipei roads', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const u = decodeURIComponent(url);
        if (u.includes('photon') && u.includes('q=中壢區')) {
          return new Response(JSON.stringify({ features: [{ geometry: { coordinates: [121.22493, 24.96535] }, properties: { name: '中壢區', countrycode: 'TW' } }] }));
        }
        if (u.includes('nominatim') && u.includes('street=民權路四段') && u.includes('city=中壢區')) {
          return new Response(JSON.stringify([{ display_name: '民權路四段, 芝芭里, 中壢區, 桃園市', lat: '25.0048534', lon: '121.2028612', type: 'tertiary' }]));
        }
        if (u.includes('nominatim')) {
          return new Response(JSON.stringify([{ display_name: '民權國小, 民權東路四段, 松山區, 臺北市', lat: '25.062', lon: '121.561' }]));
        }
        return new Response(u.includes('photon') ? '{"features":[]}' : '[]');
      }),
    );
    const results = await searchLocations('中壢區民權路四段', { lat: 25.0339, lng: 121.5645 });
    expect(results.map((r) => r.displayName)).toEqual(['民權路四段, 芝芭里, 中壢區, 桃園市']);
  });
});

describe('area + place via city name', async () => {
  const { searchLocations } = await import('./geocodeService.js');
  afterEach(() => vi.unstubAllGlobals());

  it('turns 「中壢 兒童美術館」 into 「桃園市兒童美術館」 without Overpass', async () => {
    const seen: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const u = decodeURIComponent(url);
        seen.push(u);
        if (u.includes('photon') && u.includes('q=中壢區')) {
          return new Response(JSON.stringify({ features: [{ geometry: { coordinates: [121.22493, 24.96535] }, properties: { name: '中壢區', state: '桃園市', countrycode: 'TW' } }] }));
        }
        if (u.includes('nominatim') && u.includes('q=桃園市兒童美術館')) {
          return new Response(JSON.stringify([
            { display_name: '桃園市兒童美術館, 90, 高鐵南路二段, 中壢區, 桃園市', lat: '25.0053248', lon: '121.2062576', type: 'museum' },
            { display_name: '桃園市立兒童美術館, 大智路, 八德區, 桃園市', lat: '24.9648685', lon: '121.2995397', type: 'museum' },
          ]));
        }
        return new Response(u.includes('photon') ? '{"features":[]}' : '[]');
      }),
    );
    const results = await searchLocations('中壢 兒童美術館');
    expect(results[0].displayName).toContain('桃園市兒童美術館');
    expect(seen.some((u) => u.includes('overpass'))).toBe(false);
  });
});
