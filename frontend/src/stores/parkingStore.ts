import { defineStore } from 'pinia';
import { computed, reactive, ref } from 'vue';
import { sortParkFeatures } from '../services/feeCalculator';
import { parkingApi, type QueryParksPayload } from '../services/parkingApi';
import type {
  ParkFeature,
  ParkSummary,
  ParkingFilters,
  SortMode,
  SpatialQueryMode,
} from '../types/gis';
import { useMapStore } from './mapStore';

export const useParkingStore = defineStore('parking', () => {
  const mapStore = useMapStore();

  const features = ref<ParkFeature[]>([]);
  const summary = ref<ParkSummary>({
    totalLots: 0,
    totalSpaces: 0,
    availableSpaces: 0,
    avgHourlyRate: 0,
    occupancyRate: null,
    queryAreaSqKm: null,
  });

  const loading = ref(false);
  const selectedParkId = ref<string | null>(null);

  // Spatial Query Mode
  const spatialMode = ref<SpatialQueryMode>('all');
  const bufferCenter = ref<[number, number]>([121.5645, 25.0339]);
  const bufferRadiusMeters = ref(1000);
  const drawnPolygon = ref<GeoJSON.Polygon | null>(null);
  const isDrawingPolygon = ref(false);
  const draftVertices = ref<[number, number][]>([]);

  // Filters & Fee Estimator
  const filters = reactive<ParkingFilters>({
    q: '',
    minAvailable: 0,
    maxHourlyRate: 150,
    minHeightCm: 0,
    hasEv: false,
    hasDisabled: false,
    is24h: false,
    parkingTypes: [],
  });
  const estimatedHours = ref(2);
  const sortMode = ref<SortMode>('recommended');

  // Health & Data Source info
  const tdxConfigured = ref(false);
  const supportedCities = ref<Array<{ code: string; label: string }>>([]);
  const lastSyncMessage = ref('');

  const sortedFeatures = computed(() =>
    sortParkFeatures(features.value, sortMode.value, estimatedHours.value),
  );

  const selectedPark = computed(
    () => features.value.find((f) => f.properties.id === selectedParkId.value) ?? null,
  );

  function buildQueryPayload(): QueryParksPayload {
    const centerForDistance =
      spatialMode.value === 'buffer'
        ? bufferCenter.value
        : mapStore.userLocation ?? mapStore.center;

    const payload: QueryParksPayload = {
      mode: spatialMode.value,
      center: centerForDistance,
      limit: 800,
    };

    if (filters.q) payload.q = filters.q;
    if (filters.minAvailable > 0) payload.minAvailable = filters.minAvailable;
    if (filters.maxHourlyRate < 150) payload.maxHourlyRate = filters.maxHourlyRate;
    if (filters.minHeightCm > 0) payload.minHeightCm = filters.minHeightCm;
    if (filters.hasEv) payload.hasEv = true;
    if (filters.hasDisabled) payload.hasDisabled = true;
    if (filters.is24h) payload.is24h = true;
    if (filters.parkingTypes.length > 0) payload.parkingTypes = filters.parkingTypes;

    if (spatialMode.value === 'buffer') {
      payload.radiusMeters = bufferRadiusMeters.value;
    } else if (spatialMode.value === 'polygon' && drawnPolygon.value) {
      payload.polygon = drawnPolygon.value;
    } else if (spatialMode.value === 'bbox' && mapStore.currentBbox) {
      payload.bbox = mapStore.currentBbox;
    }

    return payload;
  }

  async function fetchParks() {
    if (spatialMode.value === 'polygon' && !drawnPolygon.value) {
      return;
    }
    loading.value = true;
    try {
      const res = await parkingApi.queryParks(buildQueryPayload());
      features.value = res.features;
      summary.value = res.summary;
    } finally {
      loading.value = false;
    }
  }

  async function loadHealth() {
    try {
      const health = await parkingApi.health();
      tdxConfigured.value = health.tdxConfigured;
      supportedCities.value = health.supportedCities;
      if (health.tdxConfigured) startAutoRefresh(health.syncIntervalSeconds);
    } catch {
      // Ignore initial check failures silently
    }
  }

  // With live TDX data, re-query the map on the same cadence the backend syncs.
  let refreshTimer: ReturnType<typeof setInterval> | null = null;
  function startAutoRefresh(intervalSeconds: number) {
    if (refreshTimer) return;
    refreshTimer = setInterval(() => {
      if (!loading.value && !isDrawingPolygon.value && document.visibilityState === 'visible') {
        void fetchParks();
      }
    }, Math.max(60, intervalSeconds) * 1000);
  }

  async function exportCurrentGeoJson() {
    const blob = await parkingApi.exportGeoJson(buildQueryPayload());
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `parkgis-export-${Date.now()}.geojson`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function startBufferMode(atCenter?: [number, number]) {
    spatialMode.value = 'buffer';
    isDrawingPolygon.value = false;
    draftVertices.value = [];
    if (atCenter) {
      bufferCenter.value = atCenter;
    } else {
      bufferCenter.value = mapStore.center;
    }
    void fetchParks();
  }

  function startPolygonDraw() {
    spatialMode.value = 'polygon';
    drawnPolygon.value = null;
    draftVertices.value = [];
    isDrawingPolygon.value = true;
  }

  function completePolygonDraw(polygon: GeoJSON.Polygon) {
    drawnPolygon.value = polygon;
    isDrawingPolygon.value = false;
    draftVertices.value = [];
    spatialMode.value = 'polygon';
    void fetchParks();
  }

  function resetSpatialMode() {
    spatialMode.value = 'all';
    drawnPolygon.value = null;
    draftVertices.value = [];
    isDrawingPolygon.value = false;
    void fetchParks();
  }

  function resetFilters() {
    filters.q = '';
    filters.minAvailable = 0;
    filters.maxHourlyRate = 150;
    filters.minHeightCm = 0;
    filters.hasEv = false;
    filters.hasDisabled = false;
    filters.is24h = false;
    filters.parkingTypes = [];
    void fetchParks();
  }

  return {
    features,
    sortedFeatures,
    summary,
    loading,
    selectedParkId,
    selectedPark,
    spatialMode,
    bufferCenter,
    bufferRadiusMeters,
    drawnPolygon,
    isDrawingPolygon,
    draftVertices,
    filters,
    estimatedHours,
    sortMode,
    tdxConfigured,
    supportedCities,
    lastSyncMessage,
    fetchParks,
    loadHealth,
    exportCurrentGeoJson,
    startBufferMode,
    startPolygonDraw,
    completePolygonDraw,
    resetSpatialMode,
    resetFilters,
  };
});
