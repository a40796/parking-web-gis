import { defineStore } from 'pinia';
import { ref } from 'vue';
import type { BasemapId, DualRoutePlan } from '../types/gis';

export const useMapStore = defineStore('map', () => {
  // Default center: Taiwan overview / Taipei center until geolocation or search
  const center = ref<[number, number]>([121.5645, 25.0339]);
  const zoom = ref(13.5);
  const currentBbox = ref<[number, number, number, number] | null>(null);
  const basemap = ref<BasemapId>('osm');

  // Layer visibility controls
  const showClusters = ref(true);
  const showParkingPoints = ref(true);
  const showHeatmap = ref(false);
  const showBufferLayer = ref(true);
  const showRouteLayer = ref(true);
  const parkingLayerOpacity = ref(0.95);

  // User GPS / Origin & Destination for Routing
  const userLocation = ref<[number, number] | null>(null);
  const routeOrigin = ref<[number, number] | null>(null);
  const routeDestination = ref<[number, number] | null>(null);
  const destinationLabel = ref<string>('');
  const pickingDestinationOnMap = ref(false);
  const activeRoutePlan = ref<DualRoutePlan | null>(null);
  const flyToRequest = ref<{ center: [number, number]; zoom?: number; ts: number } | null>(
    null,
  );

  function requestFlyTo(lngLat: [number, number], targetZoom = 14.5) {
    center.value = lngLat;
    flyToRequest.value = { center: lngLat, zoom: targetZoom, ts: Date.now() };
  }

  function setDestination(lngLat: [number, number], label = '地圖自訂目的地') {
    routeDestination.value = lngLat;
    destinationLabel.value = label;
    pickingDestinationOnMap.value = false;
  }

  function clearRoute() {
    activeRoutePlan.value = null;
    routeDestination.value = null;
    destinationLabel.value = '';
    pickingDestinationOnMap.value = false;
  }

  return {
    center,
    zoom,
    currentBbox,
    basemap,
    showClusters,
    showParkingPoints,
    showHeatmap,
    showBufferLayer,
    showRouteLayer,
    parkingLayerOpacity,
    userLocation,
    routeOrigin,
    routeDestination,
    destinationLabel,
    pickingDestinationOnMap,
    activeRoutePlan,
    flyToRequest,
    requestFlyTo,
    setDestination,
    clearRoute,
  };
});
