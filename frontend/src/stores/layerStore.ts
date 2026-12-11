import { defineStore } from 'pinia';
import { ref } from 'vue';
import { parkingApi } from '../services/parkingApi';
import type { CustomLayer } from '../types/gis';

export const useLayerStore = defineStore('layers', () => {
  const layers = ref<CustomLayer[]>([]);
  const loading = ref(false);

  async function fetchLayers() {
    loading.value = true;
    try {
      layers.value = await parkingApi.getLayers();
    } finally {
      loading.value = false;
    }
  }

  async function addLayerFromGeoJson(
    name: string,
    geojson: GeoJSON.FeatureCollection,
    color = '#6366f1',
    opacity = 0.6,
  ) {
    const created = await parkingApi.createLayer({
      name,
      color,
      opacity,
      geojson,
    });
    layers.value.unshift(created);
    return created;
  }

  async function toggleLayerVisibility(layer: CustomLayer) {
    const updated = await parkingApi.updateLayer(layer.id, {
      visible: !layer.visible,
    });
    const idx = layers.value.findIndex((l) => l.id === layer.id);
    if (idx !== -1) layers.value[idx] = updated;
  }

  async function updateLayerStyle(
    layer: CustomLayer,
    patch: { color?: string; opacity?: number },
  ) {
    const updated = await parkingApi.updateLayer(layer.id, patch);
    const idx = layers.value.findIndex((l) => l.id === layer.id);
    if (idx !== -1) layers.value[idx] = updated;
  }

  async function removeLayer(id: string) {
    await parkingApi.deleteLayer(id);
    layers.value = layers.value.filter((l) => l.id !== id);
  }

  return {
    layers,
    loading,
    fetchLayers,
    addLayerFromGeoJson,
    toggleLayerVisibility,
    updateLayerStyle,
    removeLayer,
  };
});
