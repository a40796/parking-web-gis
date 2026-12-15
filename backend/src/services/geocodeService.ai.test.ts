import { describe, expect, it, vi } from 'vitest';

vi.mock('../db/pool.js', () => ({
  pool: { query: vi.fn().mockResolvedValue({ rows: [] }) },
  computeAvailabilityStatus: vi.fn(),
}));
vi.mock('./aiQueryService.js', () => ({
  interpretQuery: vi.fn(async () => ({
    searchText: '臺北市兒童美術館',
    alternatives: ['MOCA Studio'],
    city: '臺北市',
  })),
}));
const googleCalls: string[] = [];
vi.mock('./googlePlacesService.js', () => ({
  isGooglePlacesEnabled: () => true,
  searchGooglePlaces: vi.fn(async (q: string) => {
    googleCalls.push(q);
    return q === '臺北市兒童美術館'
      ? [{ displayName: '臺北市兒童美術館, 士林區', lat: 25.11, lng: 121.53, type: 'museum' }]
      : [];
  }),
}));

const { searchLocations } = await import('./geocodeService.js');

describe('searchLocations with AI + Google Places', () => {
  it('searches Google with the name the LLM produced', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const results = await searchLocations('天母那間兒童美術館');
    expect(googleCalls).toEqual(['臺北市兒童美術館']);
    expect(results[0].displayName).toContain('臺北市兒童美術館');
    // Free providers are not called when Google answered
    expect(fetchSpy).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

describe('parseInterpretation', async () => {
  const { parseInterpretation } = await vi.importActual<typeof import('./aiQueryService.js')>('./aiQueryService.js');
  it('reads JSON wrapped in a code fence', () => {
    const r = parseInterpretation('```json\n{"searchText":"臺北市兒童美術館","alternatives":["兒童美術館"],"city":"臺北市"}\n```');
    expect(r).toEqual({ searchText: '臺北市兒童美術館', alternatives: ['兒童美術館'], city: '臺北市' });
  });
  it('returns null for non-JSON', () => {
    expect(parseInterpretation('sorry')).toBeNull();
  });
});
