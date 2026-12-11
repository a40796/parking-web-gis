export type SpatialQueryMode = 'all' | 'bbox' | 'buffer' | 'polygon';
export type BasemapId = 'osm' | 'positron' | 'dark';
export type SortMode = 'recommended' | 'distance' | 'fee' | 'available';

export interface ParkProperties {
  id: string;
  source: string;
  city: string | null;
  name: string;
  address: string | null;
  parking_type: 'indoor' | 'outdoor' | 'underground' | 'mechanical' | string;
  total_spaces: number;
  available_spaces: number | null;
  ev_spaces: number;
  disabled_spaces: number;
  height_limit_cm: number | null;
  hourly_rate: number;
  max_daily_rate: number | null;
  fare_description: string | null;
  service_time: string | null;
  is_24h: boolean;
  has_ev_charging: boolean;
  has_disabled_spots: boolean;
  availability_status: 'available' | 'limited' | 'full' | 'unknown' | string;
  updated_at: string;
  distance_meters: number | null;
}

export interface ParkFeature {
  type: 'Feature';
  id: string;
  geometry: {
    type: 'Point';
    coordinates: [number, number];
  };
  properties: ParkProperties;
}

export interface ParkSummary {
  totalLots: number;
  totalSpaces: number;
  availableSpaces: number;
  avgHourlyRate: number;
  occupancyRate: number | null;
  queryAreaSqKm: number | null;
}

export interface ParkFeatureCollection {
  type: 'FeatureCollection';
  features: ParkFeature[];
  summary: ParkSummary;
}

export interface ParkingFilters {
  q: string;
  minAvailable: number;
  maxHourlyRate: number;
  minHeightCm: number;
  hasEv: boolean;
  hasDisabled: boolean;
  is24h: boolean;
  parkingTypes: string[];
}

export interface RouteLeg {
  mode: 'driving' | 'walking';
  distanceMeters: number;
  durationMinutes: number;
  geometry: GeoJSON.LineString;
  fallback: boolean;
}

export interface DualRoutePlan {
  driveLeg: RouteLeg;
  walkLeg: RouteLeg | null;
  totalDurationMinutes: number;
  totalDistanceMeters: number;
}

export interface CustomLayer {
  id: string;
  name: string;
  color: string;
  opacity: number;
  visible: boolean;
  geojson: GeoJSON.FeatureCollection;
  created_at?: string;
}

export interface GeocodeCandidate {
  displayName: string;
  lat: number;
  lng: number;
  type: string;
}
