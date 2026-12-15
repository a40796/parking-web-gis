<template>
  <div class="column q-gutter-xs full-width">
    <!-- Row 1: Menu + Search + GPS/Layers -->
    <div class="row items-center q-gutter-xs full-width no-wrap">
      <div class="gis-glass-card rounded-borders row items-center q-px-xs q-py-xs">
        <q-btn
          flat
          round
          dense
          icon="menu"
          color="primary"
          @click="$emit('toggle-sidebar')"
        >
          <q-tooltip>切換篩選與列表面板</q-tooltip>
        </q-btn>
        <div class="q-ml-xs q-mr-sm gt-sm">
          <div class="text-subtitle2 text-weight-bold text-primary row items-center no-wrap">
            <q-icon name="local_parking" size="18px" class="q-mr-xs" />
            ParkGIS
          </div>
        </div>
      </div>

      <!-- Search Location Box (Nominatim) -->
      <div class="gis-glass-card rounded-borders col-grow relative-position" style="min-width: 140px; max-width: 380px;">
        <q-input
          v-model="searchText"
          dense
          borderless
          clearable
          :placeholder="$q.screen.lt.sm ? '搜尋地點、地址...' : '搜尋任何地點、商圈或地址（例：台中歌劇院）'"
          class="q-px-sm"
          @keyup.enter="handleGeocodeSearch"
          @clear="candidates = []"
        >
          <template #prepend>
            <q-icon name="search" color="primary" />
          </template>
          <template #append>
            <q-btn
              flat
              dense
              size="sm"
              color="primary"
              label="前往"
              :loading="searching"
              @click="handleGeocodeSearch"
            />
          </template>
        </q-input>

        <q-list
          v-if="candidates.length > 0"
          bordered
          separator
          class="bg-white rounded-borders shadow-4 absolute full-width"
          style="top: 44px; left: 0; z-index: 40; max-height: 240px; overflow-y: auto;"
        >
          <q-item
            v-for="(c, idx) in candidates"
            :key="idx"
            clickable
            v-ripple
            @click="selectCandidate(c)"
          >
            <q-item-section avatar style="min-width: 28px;">
              <q-icon name="place" color="secondary" size="18px" />
            </q-item-section>
            <q-item-section>
              <q-item-label class="text-caption text-weight-medium ellipsis-2-lines">
                {{ c.displayName }}
              </q-item-label>
            </q-item-section>
          </q-item>
        </q-list>
      </div>

      <!-- Desktop inline spatial tools -->
      <div class="gt-sm gis-glass-card rounded-borders row items-center q-pa-xs q-gutter-xs">
        <q-btn
          dense
          unelevated
          size="sm"
          :color="parkingStore.spatialMode === 'all' ? 'primary' : 'grey-2'"
          :text-color="parkingStore.spatialMode === 'all' ? 'white' : 'grey-8'"
          icon="public"
          label="全部"
          @click="parkingStore.resetSpatialMode()"
        />
        <q-btn
          dense
          unelevated
          size="sm"
          :color="parkingStore.spatialMode === 'bbox' ? 'primary' : 'grey-2'"
          :text-color="parkingStore.spatialMode === 'bbox' ? 'white' : 'grey-8'"
          icon="crop_free"
          label="視窗範圍"
          @click="activateBboxMode"
        />
        <q-btn
          dense
          unelevated
          size="sm"
          :color="parkingStore.spatialMode === 'buffer' ? 'secondary' : 'grey-2'"
          :text-color="parkingStore.spatialMode === 'buffer' ? 'white' : 'grey-8'"
          icon="adjust"
          label="環域搜尋"
          @click="parkingStore.startBufferMode()"
        />
        <q-btn
          dense
          unelevated
          size="sm"
          :color="parkingStore.spatialMode === 'polygon' ? 'accent' : 'grey-2'"
          :text-color="parkingStore.spatialMode === 'polygon' ? 'white' : 'grey-8'"
          icon="polyline"
          label="多邊形框選"
          @click="parkingStore.startPolygonDraw()"
        />
      </div>

      <!-- Quick GIS Actions -->
      <div class="gis-glass-card rounded-borders row items-center q-pa-xs q-gutter-xs no-wrap">
        <q-btn
          flat
          round
          dense
          icon="my_location"
          color="primary"
          :loading="locating"
          @click="locateMe"
        >
          <q-tooltip>GPS 定位並搜尋附近車位</q-tooltip>
        </q-btn>
        <q-btn
          class="gt-sm"
          flat
          dense
          size="sm"
          icon="travel_explore"
          color="secondary"
          label="OSM探索"
          :loading="discovering"
          @click="discoverInView"
        >
          <q-tooltip>從 OpenStreetMap 即時抓取目前地圖範圍內的停車場</q-tooltip>
        </q-btn>
        <q-btn
          class="gt-sm"
          flat
          dense
          size="sm"
          icon="sync"
          color="positive"
          :label="parkingStore.tdxConfigured ? 'TDX同步' : '模擬更新'"
          :loading="syncing"
          @click="syncOrSimulate"
        >
          <q-tooltip>更新即時剩餘車位狀態</q-tooltip>
        </q-btn>
        <q-btn
          flat
          round
          dense
          icon="layers"
          :color="showLayers ? 'accent' : 'grey-8'"
          @click="$emit('toggle-layers')"
        >
          <q-tooltip>GIS 圖層管理與匯入/匯出</q-tooltip>
        </q-btn>
      </div>
    </div>

    <!-- Row 2 (Mobile & Tablet only): Scrollable horizontal spatial pill bar -->
    <div class="lt-md row no-wrap overflow-auto no-scrollbar q-gutter-xs q-pb-xs">
      <q-btn
        dense
        unelevated
        rounded
        no-wrap
        size="sm"
        class="q-px-sm"
        :color="parkingStore.spatialMode === 'all' ? 'primary' : 'white'"
        :text-color="parkingStore.spatialMode === 'all' ? 'white' : 'grey-9'"
        icon="public"
        label="全部"
        @click="parkingStore.resetSpatialMode()"
      />
      <q-btn
        dense
        unelevated
        rounded
        no-wrap
        size="sm"
        class="q-px-sm"
        :color="parkingStore.spatialMode === 'bbox' ? 'primary' : 'white'"
        :text-color="parkingStore.spatialMode === 'bbox' ? 'white' : 'grey-9'"
        icon="crop_free"
        label="視窗"
        @click="activateBboxMode"
      />
      <q-btn
        dense
        unelevated
        rounded
        no-wrap
        size="sm"
        class="q-px-sm"
        :color="parkingStore.spatialMode === 'buffer' ? 'secondary' : 'white'"
        :text-color="parkingStore.spatialMode === 'buffer' ? 'white' : 'grey-9'"
        icon="adjust"
        label="環域"
        @click="parkingStore.startBufferMode()"
      />
      <q-btn
        dense
        unelevated
        rounded
        no-wrap
        size="sm"
        class="q-px-sm"
        :color="parkingStore.spatialMode === 'polygon' ? 'accent' : 'white'"
        :text-color="parkingStore.spatialMode === 'polygon' ? 'white' : 'grey-9'"
        icon="polyline"
        label="框選"
        @click="parkingStore.startPolygonDraw()"
      />
      <q-btn
        dense
        unelevated
        rounded
        no-wrap
        size="sm"
        class="q-px-sm"
        color="white"
        text-color="secondary"
        icon="travel_explore"
        label="OSM探索"
        :loading="discovering"
        @click="discoverInView"
      />
      <q-btn
        dense
        unelevated
        rounded
        no-wrap
        size="sm"
        class="q-px-sm"
        color="white"
        text-color="positive"
        icon="sync"
        :label="parkingStore.tdxConfigured ? 'TDX同步' : '模擬'"
        :loading="syncing"
        @click="syncOrSimulate"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { useQuasar } from 'quasar';
import { ref } from 'vue';
import { parkingApi } from '../services/parkingApi';
import { useMapStore } from '../stores/mapStore';
import { useParkingStore } from '../stores/parkingStore';
import type { GeocodeCandidate } from '../types/gis';

defineProps<{
  showLayers: boolean;
}>();

defineEmits<{
  (e: 'toggle-sidebar'): void;
  (e: 'toggle-layers'): void;
}>();

const $q = useQuasar();
const mapStore = useMapStore();
const parkingStore = useParkingStore();

const searchText = ref('');
const candidates = ref<GeocodeCandidate[]>([]);
const searching = ref(false);
const locating = ref(false);
const discovering = ref(false);
const syncing = ref(false);

async function handleGeocodeSearch() {
  if (!searchText.value.trim()) return;
  searching.value = true;
  try {
    candidates.value = await parkingApi.geocode(searchText.value, mapStore.center);
    if (candidates.value.length === 0) {
      $q.notify({ type: 'warning', message: '找不到相符的地點，請嘗試其他關鍵字' });
    }
  } finally {
    searching.value = false;
  }
}

function selectCandidate(c: GeocodeCandidate) {
  const coords: [number, number] = [c.lng, c.lat];
  candidates.value = [];
  searchText.value = c.displayName.split(',')[0] || c.displayName;
  mapStore.requestFlyTo(coords, 14.8);
  mapStore.setDestination(coords, searchText.value);
  parkingStore.startBufferMode(coords);
}

function activateBboxMode() {
  parkingStore.spatialMode = 'bbox';
  parkingStore.isDrawingPolygon = false;
  void parkingStore.fetchParks();
}

function locateMe() {
  if (!navigator.geolocation) {
    $q.notify({ type: 'negative', message: '瀏覽器不支援 GPS 定位功能' });
    return;
  }
  locating.value = true;
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      locating.value = false;
      const coords: [number, number] = [pos.coords.longitude, pos.coords.latitude];
      mapStore.userLocation = coords;
      mapStore.routeOrigin = coords;
      mapStore.requestFlyTo(coords, 15);
      parkingStore.startBufferMode(coords);
      $q.notify({ type: 'positive', message: '已定位目前位置並顯示環域停車場' });
    },
    () => {
      locating.value = false;
      $q.notify({
        type: 'warning',
        message: '無法取得 GPS 定位（可能未授權），您可直接搜尋地點或點擊地圖',
      });
    },
    { enableHighAccuracy: true, timeout: 8000 },
  );
}

async function discoverInView() {
  if (!mapStore.currentBbox) return;
  discovering.value = true;
  try {
    const res = await parkingApi.discoverOsm(mapStore.currentBbox);
    $q.notify({
      type: res.discoveredCount > 0 ? 'positive' : 'info',
      message: res.message,
    });
    if (res.discoveredCount > 0) {
      await parkingStore.fetchParks();
    }
  } finally {
    discovering.value = false;
  }
}

async function syncOrSimulate() {
  syncing.value = true;
  try {
    const res = await parkingApi.syncCity();
    parkingStore.lastSyncMessage = res.message;
    $q.notify({
      type: res.mode === 'tdx' ? 'positive' : res.mode === 'error' ? 'negative' : 'warning',
      message: res.message,
      multiLine: true,
    });
    await parkingStore.fetchParks();
  } finally {
    syncing.value = false;
  }
}
</script>
