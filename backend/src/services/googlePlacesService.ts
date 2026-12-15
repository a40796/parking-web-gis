import { env } from '../config/env.js';
import type { GeocodeCandidate } from './geocodeService.js';

export function isGooglePlacesEnabled(): boolean {
  return Boolean(env.googleMapsApiKey);
}

/** Google Places API (New) Text Search, biased to Taipei and limited to Taiwan. */
export async function searchGooglePlaces(query: string): Promise<GeocodeCandidate[]> {
  if (!isGooglePlacesEnabled() || !query.trim()) return [];
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': env.googleMapsApiKey,
        'X-Goog-FieldMask': 'places.displayName,places.formattedAddress,places.location,places.primaryType',
      },
      body: JSON.stringify({
        textQuery: query,
        languageCode: 'zh-TW',
        regionCode: 'TW',
        pageSize: 6,
        locationBias: {
          circle: { center: { latitude: 25.04, longitude: 121.53 }, radius: 50000 },
        },
      }),
    });
    if (!res.ok) {
      console.warn('[google-places] HTTP', res.status, (await res.text()).slice(0, 200));
      return [];
    }
    const data = (await res.json()) as {
      places?: Array<{
        displayName?: { text?: string };
        formattedAddress?: string;
        location?: { latitude: number; longitude: number };
        primaryType?: string;
      }>;
    };
    return (data.places ?? [])
      .filter((p) => p.location)
      .map((p) => ({
        displayName: [p.displayName?.text, p.formattedAddress].filter(Boolean).join(', '),
        lat: p.location!.latitude,
        lng: p.location!.longitude,
        type: p.primaryType || 'place',
      }));
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}
