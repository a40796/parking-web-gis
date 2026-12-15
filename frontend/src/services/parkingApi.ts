import { apiClient } from '../boot/api';
import type {
  CustomLayer,
  DualRoutePlan,
  GeocodeCandidate,
  ParkFeatureCollection,
  SpatialQueryMode,
} from '../types/gis';

export interface QueryParksPayload {
  mode: SpatialQueryMode;
  bbox?: [number, number, number, number];
  center?: [number, number];
  radiusMeters?: number;
  polygon?: GeoJSON.Polygon;
  q?: string;
  minAvailable?: number;
  maxHourlyRate?: number;
  minHeightCm?: number;
  hasEv?: boolean;
  hasDisabled?: boolean;
  is24h?: boolean;
  parkingTypes?: string[];
  limit?: number;
}

export const parkingApi = {
  async health() {
    const { data } = await apiClient.get('/health');
    return data as {
      ok: boolean;
      database: string;
      postgisVersion?: string;
      totalParkingLots: number;
      tdxParkingLots: number;
      tdxConfigured: boolean;
      tdxCities: string[];
      syncIntervalSeconds: number;
      lastSync: { city: string; status: string; message: string; syncedAt: string } | null;
      supportedCities: Array<{ code: string; label: string }>;
    };
  },

  async queryParks(payload: QueryParksPayload): Promise<ParkFeatureCollection> {
    const { data } = await apiClient.post<ParkFeatureCollection>('/parks/query', payload);
    return data;
  },

  async exportGeoJson(payload: QueryParksPayload): Promise<Blob> {
    const { data } = await apiClient.post('/parks/export', payload, {
      responseType: 'blob',
    });
    return data as Blob;
  },

  async geocode(q: string, near?: [number, number]): Promise<GeocodeCandidate[]> {
    const params: Record<string, string | number> = { q };
    if (near) {
      params.lng = near[0];
      params.lat = near[1];
    }
    const { data } = await apiClient.get<{ candidates: GeocodeCandidate[] }>(
      '/parks/geocode',
      { params },
    );
    return data.candidates;
  },

  async discoverOsm(bbox: [number, number, number, number]) {
    const { data } = await apiClient.post<{
      discoveredCount: number;
      message: string;
    }>('/parks/discover', { bbox });
    return data;
  },

  /** Without a city, the backend syncs every city in TDX_CITIES. */
  async syncCity(city?: string) {
    const { data } = await apiClient.post<{
      mode: 'tdx' | 'mock' | 'error';
      city: string;
      syncedCount: number;
      message: string;
    }>('/sync', city ? { city } : {});
    return data;
  },

  async simulateTick() {
    const { data } = await apiClient.post<{
      mode: string;
      updatedCount: number;
      message: string;
    }>('/simulate');
    return data;
  },

  async planRoute(payload: {
    origin: [number, number];
    parking: [number, number];
    destination?: [number, number];
  }): Promise<DualRoutePlan> {
    const { data } = await apiClient.post<DualRoutePlan>('/routes/plan', payload);
    return data;
  },

  async getLayers(): Promise<CustomLayer[]> {
    const { data } = await apiClient.get<{ layers: CustomLayer[] }>('/layers');
    return data.layers;
  },

  async createLayer(payload: {
    name: string;
    color: string;
    opacity: number;
    geojson: GeoJSON.FeatureCollection;
  }): Promise<CustomLayer> {
    const { data } = await apiClient.post<{ layer: CustomLayer }>('/layers', payload);
    return data.layer;
  },

  async updateLayer(
    id: string,
    payload: Partial<Pick<CustomLayer, 'name' | 'color' | 'opacity' | 'visible'>>,
  ): Promise<CustomLayer> {
    const { data } = await apiClient.patch<{ layer: CustomLayer }>(`/layers/${id}`, payload);
    return data.layer;
  },

  async deleteLayer(id: string): Promise<void> {
    await apiClient.delete(`/layers/${id}`);
  },
};
