<template>
  <div class="relative-position full-width full-height">
    <div ref="mapContainer" class="full-width full-height" />

    <!-- Drawing Polygon Floating HUD -->
    <div
      v-if="parkingStore.isDrawingPolygon"
      class="absolute-bottom-left q-ma-md q-pa-sm rounded-borders gis-glass-card row items-center q-gutter-sm"
      style="z-index: 20; left: 50%; transform: translateX(-50%); bottom: 28px;"
    >
      <q-icon name="polyline" color="primary" size="20px" />
      <span class="text-caption text-weight-medium">
        點擊地圖新增多邊形頂點（已選 {{ parkingStore.draftVertices.length }} 點）
      </span>
      <q-btn
        dense
        unelevated
        size="sm"
        color="primary"
        label="完成框選"
        :disable="parkingStore.draftVertices.length < 3"
        @click="finishPolygon"
      />
      <q-btn
        dense
        flat
        size="sm"
        color="grey-7"
        label="取消"
        @click="parkingStore.resetSpatialMode()"
      />
    </div>

    <!-- Picking Destination HUD -->
    <div
      v-if="mapStore.pickingDestinationOnMap"
      class="absolute-bottom-left q-ma-md q-pa-sm rounded-borders gis-glass-card row items-center q-gutter-sm"
      style="z-index: 20; left: 50%; transform: translateX(-50%); bottom: 28px;"
    >
      <q-icon name="flag" color="positive" size="20px" />
      <span class="text-caption text-weight-medium">
        請點擊地圖設定「步行目的地」位置
      </span>
      <q-btn
        dense
        flat
        size="sm"
        color="grey-7"
        label="取消"
        @click="mapStore.pickingDestinationOnMap = false"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import * as turf from '@turf/turf';
import maplibregl, { type GeoJSONSource, type StyleSpecification } from 'maplibre-gl';
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useLayerStore } from '../stores/layerStore';
import { useMapStore } from '../stores/mapStore';
import { useParkingStore } from '../stores/parkingStore';
import type { BasemapId } from '../types/gis';

const mapStore = useMapStore();
const parkingStore = useParkingStore();
const layerStore = useLayerStore();

const mapContainer = ref<HTMLElement | null>(null);
let map: maplibregl.Map | null = null;
let userMarker: maplibregl.Marker | null = null;
let destMarker: maplibregl.Marker | null = null;
let bufferMarker: maplibregl.Marker | null = null;

function buildBasemapStyle(id: BasemapId): StyleSpecification {
  if (id === 'dark') {
    return {
      version: 8,
      sources: {
        basemap: {
          type: 'raster',
          tiles: [
            'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
          ],
          tileSize: 256,
          maxzoom: 18,
          attribution: 'Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics',
        },
      },
      layers: [
        {
          id: 'basemap-layer',
          type: 'raster',
          source: 'basemap',
        },
      ],
    };
  }

  const isLightGis = id === 'positron';
  return {
    version: 8,
    sources: {
      basemap: {
        type: 'raster',
        tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
        tileSize: 256,
        maxzoom: 19,
        attribution: '© OpenStreetMap contributors',
      },
    },
    layers: [
      {
        id: 'basemap-layer',
        type: 'raster',
        source: 'basemap',
        paint: isLightGis
          ? {
              'raster-saturation': -0.88,
              'raster-contrast': -0.15,
              'raster-brightness-min': 0.22,
            }
          : {},
      },
    ],
  };
}

function getParksGeoJson(): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: parkingStore.features.map((f) => ({
      ...f,
      properties: {
        ...f.properties,
        avail_label:
          f.properties.available_spaces !== null
            ? String(f.properties.available_spaces)
            : '?',
        heat_weight: Math.max(1, Math.min(10, (f.properties.total_spaces || 50) / 150)),
      },
    })),
  };
}

function getBufferGeoJson(): GeoJSON.FeatureCollection {
  if (parkingStore.spatialMode !== 'buffer' || !mapStore.showBufferLayer) {
    return { type: 'FeatureCollection', features: [] };
  }
  const circle = turf.circle(
    parkingStore.bufferCenter,
    parkingStore.bufferRadiusMeters / 1000,
    { steps: 64, units: 'kilometers' },
  );
  return { type: 'FeatureCollection', features: [circle] };
}

function getPolygonGeoJson(): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];
  if (parkingStore.drawnPolygon) {
    features.push({
      type: 'Feature',
      properties: { kind: 'completed' },
      geometry: parkingStore.drawnPolygon,
    });
  } else if (parkingStore.draftVertices.length >= 2) {
    const firstVertex = parkingStore.draftVertices[0];
    if (firstVertex) {
      features.push({
        type: 'Feature',
        properties: { kind: 'draft-line' },
        geometry: {
          type: 'LineString',
          coordinates: [...parkingStore.draftVertices, firstVertex],
        },
      });
    }
  }
  for (const v of parkingStore.draftVertices) {
    features.push({
      type: 'Feature',
      properties: { kind: 'vertex' },
      geometry: { type: 'Point', coordinates: v },
    });
  }
  return { type: 'FeatureCollection', features };
}

function getRoutesGeoJson(): GeoJSON.FeatureCollection {
  if (!mapStore.activeRoutePlan || !mapStore.showRouteLayer) {
    return { type: 'FeatureCollection', features: [] };
  }
  const features: GeoJSON.Feature[] = [
    {
      type: 'Feature',
      properties: { leg: 'driving' },
      geometry: mapStore.activeRoutePlan.driveLeg.geometry,
    },
  ];
  if (mapStore.activeRoutePlan.walkLeg) {
    features.push({
      type: 'Feature',
      properties: { leg: 'walking' },
      geometry: mapStore.activeRoutePlan.walkLeg.geometry,
    });
  }
  return { type: 'FeatureCollection', features };
}

function syncCustomLayers() {
  if (!map || !map.isStyleLoaded()) return;

  // Remove stale custom layer sources/layers not present anymore
  const activeIds = new Set(layerStore.layers.map((l) => l.id));
  const styleLayers = map.getStyle()?.layers ?? [];
  for (const sl of styleLayers) {
    if (sl.id.startsWith('custom-layer-')) {
      const idPart = sl.id
        .replace('custom-layer-', '')
        .replace(/-(fill|line|point)$/, '');
      if (!activeIds.has(idPart) && map.getLayer(sl.id)) {
        map.removeLayer(sl.id);
      }
    }
  }

  for (const layer of layerStore.layers) {
    const srcId = `custom-src-${layer.id}`;
    const fillId = `custom-layer-${layer.id}-fill`;
    const lineId = `custom-layer-${layer.id}-line`;
    const ptId = `custom-layer-${layer.id}-point`;

    if (!map.getSource(srcId)) {
      map.addSource(srcId, {
        type: 'geojson',
        data: layer.geojson,
      });
    } else {
      (map.getSource(srcId) as GeoJSONSource).setData(layer.geojson);
    }

    const vis = layer.visible ? 'visible' : 'none';
    const beforeLayer = map.getLayer('parks-heatmap') ? 'parks-heatmap' : undefined;

    if (!map.getLayer(fillId)) {
      map.addLayer(
        {
          id: fillId,
          type: 'fill',
          source: srcId,
          filter: ['==', '$type', 'Polygon'],
          paint: {
            'fill-color': layer.color,
            'fill-opacity': layer.opacity * 0.4,
          },
          layout: { visibility: vis },
        },
        beforeLayer,
      );
    } else {
      map.setLayoutProperty(fillId, 'visibility', vis);
      map.setPaintProperty(fillId, 'fill-color', layer.color);
      map.setPaintProperty(fillId, 'fill-opacity', layer.opacity * 0.4);
    }

    if (!map.getLayer(lineId)) {
      map.addLayer(
        {
          id: lineId,
          type: 'line',
          source: srcId,
          filter: ['in', '$type', 'LineString', 'Polygon'],
          paint: {
            'line-color': layer.color,
            'line-width': 2.5,
            'line-opacity': layer.opacity,
          },
          layout: { visibility: vis },
        },
        beforeLayer,
      );
    } else {
      map.setLayoutProperty(lineId, 'visibility', vis);
      map.setPaintProperty(lineId, 'line-color', layer.color);
      map.setPaintProperty(lineId, 'line-opacity', layer.opacity);
    }

    if (!map.getLayer(ptId)) {
      map.addLayer(
        {
          id: ptId,
          type: 'circle',
          source: srcId,
          filter: ['==', '$type', 'Point'],
          paint: {
            'circle-radius': 6,
            'circle-color': layer.color,
            'circle-opacity': layer.opacity,
            'circle-stroke-width': 1.5,
            'circle-stroke-color': '#ffffff',
          },
          layout: { visibility: vis },
        },
        beforeLayer,
      );
    } else {
      map.setLayoutProperty(ptId, 'visibility', vis);
      map.setPaintProperty(ptId, 'circle-color', layer.color);
      map.setPaintProperty(ptId, 'circle-opacity', layer.opacity);
    }
  }
}

function setupCoreSourcesAndLayers() {
  if (!map) return;

  // 1. Buffer & Polygon spatial query sources
  map.addSource('buffer-src', { type: 'geojson', data: getBufferGeoJson() });
  map.addLayer({
    id: 'buffer-fill',
    type: 'fill',
    source: 'buffer-src',
    paint: { 'fill-color': '#0284c7', 'fill-opacity': 0.12 },
  });
  map.addLayer({
    id: 'buffer-outline',
    type: 'line',
    source: 'buffer-src',
    paint: {
      'line-color': '#0284c7',
      'line-width': 2,
      'line-dasharray': [3, 2],
    },
  });

  map.addSource('polygon-src', { type: 'geojson', data: getPolygonGeoJson() });
  map.addLayer({
    id: 'polygon-fill',
    type: 'fill',
    source: 'polygon-src',
    filter: ['==', '$type', 'Polygon'],
    paint: { 'fill-color': '#6366f1', 'fill-opacity': 0.16 },
  });
  map.addLayer({
    id: 'polygon-line',
    type: 'line',
    source: 'polygon-src',
    filter: ['in', '$type', 'Polygon', 'LineString'],
    paint: { 'line-color': '#4f46e5', 'line-width': 2.5 },
  });
  map.addLayer({
    id: 'polygon-vertices',
    type: 'circle',
    source: 'polygon-src',
    filter: ['==', '$type', 'Point'],
    paint: {
      'circle-radius': 5,
      'circle-color': '#ffffff',
      'circle-stroke-width': 2,
      'circle-stroke-color': '#4f46e5',
    },
  });

  // 2. Heatmap source (unclustered)
  map.addSource('parks-raw-src', { type: 'geojson', data: getParksGeoJson() });
  map.addLayer({
    id: 'parks-heatmap',
    type: 'heatmap',
    source: 'parks-raw-src',
    layout: { visibility: mapStore.showHeatmap ? 'visible' : 'none' },
    paint: {
      'heatmap-weight': ['get', 'heat_weight'],
      'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 8, 1, 15, 2.5],
      'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 8, 18, 15, 38],
      'heatmap-opacity': 0.78,
    },
  });

  // 3. Clustered parking points source
  map.addSource('parks-cluster-src', {
    type: 'geojson',
    data: getParksGeoJson(),
    cluster: true,
    clusterMaxZoom: 13,
    clusterRadius: 48,
  });

  map.addLayer({
    id: 'parks-clusters',
    type: 'circle',
    source: 'parks-cluster-src',
    filter: ['has', 'point_count'],
    layout: {
      visibility: mapStore.showParkingPoints && mapStore.showClusters ? 'visible' : 'none',
    },
    paint: {
      'circle-color': [
        'step',
        ['get', 'point_count'],
        '#0ea5e9',
        8,
        '#0f766e',
        20,
        '#4f46e5',
      ],
      'circle-radius': ['step', ['get', 'point_count'], 18, 8, 24, 20, 30],
      'circle-stroke-width': 2.5,
      'circle-stroke-color': '#ffffff',
      'circle-opacity': mapStore.parkingLayerOpacity,
    },
  });

  map.addLayer({
    id: 'parks-cluster-count',
    type: 'symbol',
    source: 'parks-cluster-src',
    filter: ['has', 'point_count'],
    layout: {
      visibility: mapStore.showParkingPoints && mapStore.showClusters ? 'visible' : 'none',
      'text-field': ['get', 'point_count_abbreviated'],
      'text-size': 13,
      'text-font': ['Open Sans Bold', 'Arial Unicode MS Bold'],
    },
    paint: { 'text-color': '#ffffff' },
  });

  // Unclustered markers (from cluster source when clustered, or raw source when cluster disabled)
  map.addLayer({
    id: 'parks-points-clustered',
    type: 'circle',
    source: 'parks-cluster-src',
    filter: ['!', ['has', 'point_count']],
    layout: {
      visibility: mapStore.showParkingPoints && mapStore.showClusters ? 'visible' : 'none',
    },
    paint: {
      'circle-radius': 13,
      'circle-color': [
        'match',
        ['get', 'availability_status'],
        'available',
        '#10b981',
        'limited',
        '#f59e0b',
        'full',
        '#ef4444',
        '#64748b',
      ],
      'circle-stroke-width': ['case', ['get', 'has_ev_charging'], 3, 2],
      'circle-stroke-color': ['case', ['get', 'has_ev_charging'], '#38bdf8', '#ffffff'],
      'circle-opacity': mapStore.parkingLayerOpacity,
    },
  });

  map.addLayer({
    id: 'parks-points-flat',
    type: 'circle',
    source: 'parks-raw-src',
    layout: {
      visibility: mapStore.showParkingPoints && !mapStore.showClusters ? 'visible' : 'none',
    },
    paint: {
      'circle-radius': 12,
      'circle-color': [
        'match',
        ['get', 'availability_status'],
        'available',
        '#10b981',
        'limited',
        '#f59e0b',
        'full',
        '#ef4444',
        '#64748b',
      ],
      'circle-stroke-width': ['case', ['get', 'has_ev_charging'], 3, 2],
      'circle-stroke-color': ['case', ['get', 'has_ev_charging'], '#38bdf8', '#ffffff'],
      'circle-opacity': mapStore.parkingLayerOpacity,
    },
  });

  map.addLayer({
    id: 'parks-labels-clustered',
    type: 'symbol',
    source: 'parks-cluster-src',
    filter: ['!', ['has', 'point_count']],
    layout: {
      visibility: mapStore.showParkingPoints && mapStore.showClusters ? 'visible' : 'none',
      'text-field': ['get', 'avail_label'],
      'text-size': 10,
      'text-allow-overlap': true,
    },
    paint: { 'text-color': '#ffffff' },
  });

  map.addLayer({
    id: 'parks-labels-flat',
    type: 'symbol',
    source: 'parks-raw-src',
    layout: {
      visibility: mapStore.showParkingPoints && !mapStore.showClusters ? 'visible' : 'none',
      'text-field': ['get', 'avail_label'],
      'text-size': 10,
      'text-allow-overlap': true,
    },
    paint: { 'text-color': '#ffffff' },
  });

  // 4. Route lines
  map.addSource('route-src', { type: 'geojson', data: getRoutesGeoJson() });
  map.addLayer({
    id: 'route-driving-line',
    type: 'line',
    source: 'route-src',
    filter: ['==', ['get', 'leg'], 'driving'],
    paint: {
      'line-color': '#0284c7',
      'line-width': 5,
      'line-opacity': 0.88,
    },
  });
  map.addLayer({
    id: 'route-walking-line',
    type: 'line',
    source: 'route-src',
    filter: ['==', ['get', 'leg'], 'walking'],
    paint: {
      'line-color': '#10b981',
      'line-width': 4,
      'line-dasharray': [2, 2],
      'line-opacity': 0.92,
    },
  });

  syncCustomLayers();
}

function updateMarkers() {
  if (!map) return;

  if (mapStore.userLocation) {
    if (!userMarker) {
      const el = document.createElement('div');
      el.style.cssText =
        'width:16px;height:16px;border-radius:50%;background:#2563eb;border:3px solid #fff;box-shadow:0 0 0 5px rgba(37,99,235,0.28);';
      userMarker = new maplibregl.Marker({ element: el })
        .setLngLat(mapStore.userLocation)
        .addTo(map);
    } else {
      userMarker.setLngLat(mapStore.userLocation);
    }
  } else if (userMarker) {
    userMarker.remove();
    userMarker = null;
  }

  if (mapStore.routeDestination) {
    if (!destMarker) {
      destMarker = new maplibregl.Marker({ color: '#10b981' })
        .setLngLat(mapStore.routeDestination)
        .addTo(map);
    } else {
      destMarker.setLngLat(mapStore.routeDestination);
    }
  } else if (destMarker) {
    destMarker.remove();
    destMarker = null;
  }

  if (parkingStore.spatialMode === 'buffer') {
    if (!bufferMarker) {
      const el = document.createElement('div');
      el.style.cssText =
        'width:14px;height:14px;border-radius:50%;background:#0284c7;border:2.5px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.3);';
      bufferMarker = new maplibregl.Marker({ element: el })
        .setLngLat(parkingStore.bufferCenter)
        .addTo(map);
    } else {
      bufferMarker.setLngLat(parkingStore.bufferCenter);
    }
  } else if (bufferMarker) {
    bufferMarker.remove();
    bufferMarker = null;
  }
}

function finishPolygon() {
  const firstVertex = parkingStore.draftVertices[0];
  if (!firstVertex || parkingStore.draftVertices.length < 3) return;
  const ring: GeoJSON.Position[] = [...parkingStore.draftVertices, firstVertex];
  parkingStore.completePolygonDraw({
    type: 'Polygon',
    coordinates: [ring],
  });
}

function updateBboxInStore() {
  if (!map) return;
  const b = map.getBounds();
  mapStore.currentBbox = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
  const c = map.getCenter();
  mapStore.center = [c.lng, c.lat];
  mapStore.zoom = map.getZoom();
}

onMounted(() => {
  if (!mapContainer.value) return;

  map = new maplibregl.Map({
    container: mapContainer.value,
    style: buildBasemapStyle(mapStore.basemap),
    center: mapStore.center,
    zoom: mapStore.zoom,
  });

  map.addControl(new maplibregl.NavigationControl(), 'bottom-right');
  map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left');

  map.on('style.load', () => {
    setupCoreSourcesAndLayers();
    updateMarkers();
  });

  map.on('moveend', () => {
    updateBboxInStore();
    if (parkingStore.spatialMode === 'bbox') {
      void parkingStore.fetchParks();
    }
  });

  map.on('click', 'parks-clusters', async (e) => {
    if (!map) return;
    const feature = e.features?.[0];
    if (!feature) return;
    const clusterId = feature.properties?.cluster_id;
    const source = map.getSource('parks-cluster-src') as GeoJSONSource;
    const zoom = await source.getClusterExpansionZoom(clusterId);
    const coords = (feature.geometry as GeoJSON.Point).coordinates as [number, number];
    map.easeTo({ center: coords, zoom });
  });

  const handlePointClick = (e: maplibregl.MapLayerMouseEvent) => {
    const id = e.features?.[0]?.properties?.id as string | undefined;
    if (id) {
      parkingStore.selectedParkId = id;
    }
  };
  map.on('click', 'parks-points-clustered', handlePointClick);
  map.on('click', 'parks-points-flat', handlePointClick);

  for (const layerId of [
    'parks-clusters',
    'parks-points-clustered',
    'parks-points-flat',
  ]) {
    map.on('mouseenter', layerId, () => {
      if (map) map.getCanvas().style.cursor = 'pointer';
    });
    map.on('mouseleave', layerId, () => {
      if (map) map.getCanvas().style.cursor = '';
    });
  }

  map.on('click', (e) => {
    const coords: [number, number] = [e.lngLat.lng, e.lngLat.lat];

    if (mapStore.pickingDestinationOnMap) {
      mapStore.setDestination(coords);
      return;
    }

    if (parkingStore.isDrawingPolygon) {
      parkingStore.draftVertices.push(coords);
      return;
    }

    // Skip if click hit a parking marker or cluster
    const hit = map?.queryRenderedFeatures(e.point, {
      layers: ['parks-clusters', 'parks-points-clustered', 'parks-points-flat'],
    });
    if (hit && hit.length > 0) return;

    if (parkingStore.spatialMode === 'buffer') {
      parkingStore.bufferCenter = coords;
      void parkingStore.fetchParks();
    }
  });

  updateBboxInStore();
});

onBeforeUnmount(() => {
  map?.remove();
  map = null;
});

watch(
  () => mapStore.basemap,
  (next) => {
    if (!map) return;
    map.setStyle(buildBasemapStyle(next));
  },
);

watch(
  () => parkingStore.features,
  () => {
    if (!map || !map.isStyleLoaded()) return;
    const data = getParksGeoJson();
    (map.getSource('parks-raw-src') as GeoJSONSource | undefined)?.setData(data);
    (map.getSource('parks-cluster-src') as GeoJSONSource | undefined)?.setData(data);
  },
  { deep: true },
);

watch(
  [
    () => parkingStore.spatialMode,
    () => parkingStore.bufferCenter,
    () => parkingStore.bufferRadiusMeters,
    () => mapStore.showBufferLayer,
  ],
  () => {
    if (map && map.isStyleLoaded()) {
      (map.getSource('buffer-src') as GeoJSONSource | undefined)?.setData(
        getBufferGeoJson(),
      );
    }
    updateMarkers();
  },
  { deep: true },
);

watch(
  [() => parkingStore.drawnPolygon, () => parkingStore.draftVertices],
  () => {
    if (!map || !map.isStyleLoaded()) return;
    (map.getSource('polygon-src') as GeoJSONSource | undefined)?.setData(
      getPolygonGeoJson(),
    );
  },
  { deep: true },
);

watch(
  [() => mapStore.activeRoutePlan, () => mapStore.showRouteLayer],
  () => {
    if (!map || !map.isStyleLoaded()) return;
    const routeData = getRoutesGeoJson();
    (map.getSource('route-src') as GeoJSONSource | undefined)?.setData(routeData);
    if (routeData.features.length > 0) {
      const box = turf.bbox(routeData) as [number, number, number, number];
      map.fitBounds(box, { padding: 90, maxZoom: 16, duration: 700 });
    }
  },
  { deep: true },
);

watch(
  [
    () => mapStore.showClusters,
    () => mapStore.showParkingPoints,
    () => mapStore.showHeatmap,
    () => mapStore.parkingLayerOpacity,
  ],
  () => {
    if (!map || !map.isStyleLoaded()) return;
    const visCluster =
      mapStore.showParkingPoints && mapStore.showClusters ? 'visible' : 'none';
    const visFlat =
      mapStore.showParkingPoints && !mapStore.showClusters ? 'visible' : 'none';
    const visHeat = mapStore.showHeatmap ? 'visible' : 'none';

    map.setLayoutProperty('parks-clusters', 'visibility', visCluster);
    map.setLayoutProperty('parks-cluster-count', 'visibility', visCluster);
    map.setLayoutProperty('parks-points-clustered', 'visibility', visCluster);
    map.setLayoutProperty('parks-labels-clustered', 'visibility', visCluster);

    map.setLayoutProperty('parks-points-flat', 'visibility', visFlat);
    map.setLayoutProperty('parks-labels-flat', 'visibility', visFlat);
    map.setLayoutProperty('parks-heatmap', 'visibility', visHeat);

    map.setPaintProperty('parks-clusters', 'circle-opacity', mapStore.parkingLayerOpacity);
    map.setPaintProperty(
      'parks-points-clustered',
      'circle-opacity',
      mapStore.parkingLayerOpacity,
    );
    map.setPaintProperty(
      'parks-points-flat',
      'circle-opacity',
      mapStore.parkingLayerOpacity,
    );
  },
);

watch(
  () => layerStore.layers,
  () => {
    syncCustomLayers();
  },
  { deep: true },
);

watch(
  [() => mapStore.userLocation, () => mapStore.routeDestination],
  () => {
    updateMarkers();
  },
  { deep: true },
);

watch(
  () => mapStore.flyToRequest,
  (req) => {
    if (!req || !map) return;
    map.flyTo({
      center: req.center,
      zoom: req.zoom ?? 14.5,
      essential: true,
    });
  },
);
</script>
