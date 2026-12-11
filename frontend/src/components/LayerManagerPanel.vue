<template>
  <q-card
    class="gis-glass-card q-pa-md"
    :class="$q.screen.lt.sm ? 'mobile-bottom-sheet full-width' : 'rounded-borders'"
    :style="$q.screen.lt.sm ? 'max-height: 78vh; overflow-y: auto;' : 'width: 340px; max-height: 78vh; overflow-y: auto;'"
  >
    <div class="row items-center justify-between q-mb-sm">
      <div class="text-subtitle2 text-weight-bold text-grey-9 row items-center">
        <q-icon name="layers" color="accent" size="18px" class="q-mr-xs" />
        GIS 圖層與樣式管理
      </div>
      <q-btn flat round dense icon="close" size="sm" @click="$emit('close')" />
    </div>

    <!-- Basemap Selector -->
    <div class="text-caption text-weight-bold text-grey-7 q-mb-xs">底圖樣式</div>
    <q-btn-toggle
      v-model="mapStore.basemap"
      spread
      dense
      unelevated
      size="sm"
      toggle-color="primary"
      color="grey-2"
      text-color="grey-8"
      class="q-mb-md"
      :options="[
        { label: 'OSM 街道', value: 'osm' },
        { label: '淺色 GIS', value: 'positron' },
        { label: '衛星影像', value: 'dark' },
      ]"
    />

    <!-- Core GIS Layers -->
    <div class="text-caption text-weight-bold text-grey-7 q-mb-xs">核心分析圖層</div>
    <q-list dense bordered separator class="rounded-borders bg-white q-mb-md">
      <q-item tag="label">
        <q-item-section>
          <q-item-label class="text-caption">停車場點位圖層</q-item-label>
        </q-item-section>
        <q-item-section side>
          <q-toggle v-model="mapStore.showParkingPoints" dense color="primary" />
        </q-item-section>
      </q-item>
      <q-item tag="label">
        <q-item-section>
          <q-item-label class="text-caption">空間群聚模式 (Cluster)</q-item-label>
        </q-item-section>
        <q-item-section side>
          <q-toggle v-model="mapStore.showClusters" dense color="primary" />
        </q-item-section>
      </q-item>
      <q-item tag="label">
        <q-item-section>
          <q-item-label class="text-caption">車位供給熱區圖 (Heatmap)</q-item-label>
        </q-item-section>
        <q-item-section side>
          <q-toggle v-model="mapStore.showHeatmap" dense color="warning" />
        </q-item-section>
      </q-item>
      <q-item tag="label">
        <q-item-section>
          <q-item-label class="text-caption">環域 / 框選邊界圖層</q-item-label>
        </q-item-section>
        <q-item-section side>
          <q-toggle v-model="mapStore.showBufferLayer" dense color="secondary" />
        </q-item-section>
      </q-item>
      <q-item>
        <q-item-section>
          <q-item-label class="text-caption q-mb-xs">
            點位圖層透明度 ({{ Math.round(mapStore.parkingLayerOpacity * 100) }}%)
          </q-item-label>
          <q-slider
            v-model="mapStore.parkingLayerOpacity"
            :min="0.2"
            :max="1"
            :step="0.05"
            dense
            color="primary"
          />
        </q-item-section>
      </q-item>
    </q-list>

    <!-- Custom GeoJSON Upload -->
    <div class="row items-center justify-between q-mb-xs">
      <div class="text-caption text-weight-bold text-grey-7">自訂 GeoJSON 圖層</div>
      <div class="row q-gutter-xs">
        <q-btn
          flat
          dense
          size="xs"
          color="primary"
          icon="upload_file"
          label="上傳 GeoJSON"
          @click="triggerFileInput"
        />
      </div>
    </div>
    <input
      ref="fileInput"
      type="file"
      accept=".geojson,.json,application/geo+json,application/json"
      class="hidden"
      @change="handleGeoJsonUpload"
    />

    <div
      v-if="layerStore.layers.length === 0"
      class="text-caption text-grey-6 bg-grey-1 q-pa-sm rounded-borders text-center"
    >
      尚未上傳自訂 GeoJSON 圖層，可上傳點、線或多邊形圖資進行疊加或空間查詢。
    </div>

    <q-list v-else dense bordered separator class="rounded-borders bg-white">
      <q-item v-for="layer in layerStore.layers" :key="layer.id" class="q-py-xs">
        <q-item-section avatar style="min-width: 28px;">
          <q-checkbox
            :model-value="layer.visible"
            dense
            :style="{ color: layer.color }"
            @update:model-value="layerStore.toggleLayerVisibility(layer)"
          />
        </q-item-section>
        <q-item-section>
          <q-item-label class="text-caption text-weight-medium ellipsis">
            {{ layer.name }}
          </q-item-label>
          <q-item-label caption style="font-size: 10px;">
            {{ layer.geojson.features.length }} 個圖徵
          </q-item-label>
        </q-item-section>
        <q-item-section side>
          <div class="row items-center no-wrap q-gutter-xs">
            <q-btn
              v-if="hasPolygonFeature(layer)"
              flat
              round
              dense
              size="xs"
              icon="filter_center_focus"
              color="accent"
              @click="useLayerAsPolygonQuery(layer)"
            >
              <q-tooltip>以此多邊形框選查詢停車場</q-tooltip>
            </q-btn>
            <q-btn
              flat
              round
              dense
              size="xs"
              icon="my_location"
              color="primary"
              @click="zoomToLayer(layer)"
            >
              <q-tooltip>縮放至圖層</q-tooltip>
            </q-btn>
            <q-btn
              flat
              round
              dense
              size="xs"
              icon="delete"
              color="negative"
              @click="layerStore.removeLayer(layer.id)"
            />
          </div>
        </q-item-section>
      </q-item>
    </q-list>
  </q-card>
</template>

<script setup lang="ts">
import * as turf from '@turf/turf';
import { useQuasar } from 'quasar';
import { ref } from 'vue';
import { useLayerStore } from '../stores/layerStore';
import { useMapStore } from '../stores/mapStore';
import { useParkingStore } from '../stores/parkingStore';
import type { CustomLayer } from '../types/gis';

defineEmits<{ (e: 'close'): void }>();

const $q = useQuasar();
const mapStore = useMapStore();
const layerStore = useLayerStore();
const parkingStore = useParkingStore();
const fileInput = ref<HTMLInputElement | null>(null);

const PALETTE = ['#6366f1', '#ec4899', '#f59e0b', '#06b6d4', '#8b5cf6'];

function triggerFileInput() {
  fileInput.value?.click();
}

function normalizeToFeatureCollection(raw: unknown): GeoJSON.FeatureCollection | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as { type?: string; features?: unknown[]; geometry?: GeoJSON.Geometry };
  if (obj.type === 'FeatureCollection' && Array.isArray(obj.features)) {
    return obj as GeoJSON.FeatureCollection;
  }
  if (obj.type === 'Feature' && obj.geometry) {
    return {
      type: 'FeatureCollection',
      features: [obj as GeoJSON.Feature],
    };
  }
  return null;
}

async function handleGeoJsonUpload(evt: Event) {
  const input = evt.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;

  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const fc = normalizeToFeatureCollection(parsed);
    if (!fc || fc.features.length === 0) {
      $q.notify({ type: 'negative', message: '無效的 GeoJSON FeatureCollection 檔案' });
      return;
    }
    const color = PALETTE[layerStore.layers.length % PALETTE.length];
    const name = file.name.replace(/\.(geo)?json$/i, '');
    const created = await layerStore.addLayerFromGeoJson(name, fc, color, 0.7);
    zoomToLayer(created);
    $q.notify({ type: 'positive', message: `已匯入圖層「${name}」並儲存至 PostGIS` });
  } catch {
    $q.notify({ type: 'negative', message: '解析 GeoJSON 失敗，請確認檔案格式' });
  } finally {
    input.value = '';
  }
}

function hasPolygonFeature(layer: CustomLayer): boolean {
  return layer.geojson.features.some(
    (f) => f.geometry?.type === 'Polygon' || f.geometry?.type === 'MultiPolygon',
  );
}

function useLayerAsPolygonQuery(layer: CustomLayer) {
  const polyFeature = layer.geojson.features.find(
    (f) => f.geometry?.type === 'Polygon',
  );
  if (!polyFeature || polyFeature.geometry.type !== 'Polygon') {
    $q.notify({ type: 'warning', message: '目前僅支援單一 Polygon 作為查詢邊界' });
    return;
  }
  parkingStore.completePolygonDraw(polyFeature.geometry);
  zoomToLayer(layer);
  $q.notify({ type: 'positive', message: `已套用「${layer.name}」邊界進行空間查詢` });
}

function zoomToLayer(layer: CustomLayer) {
  try {
    const center = turf.center(layer.geojson);
    const coords = center.geometry.coordinates as [number, number];
    mapStore.requestFlyTo(coords, 14);
  } catch {
    // Ignore zoom errors on malformed geometries
  }
}
</script>
