<template>
  <q-page
    class="relative-position overflow-hidden"
    style="height: 100dvh; width: 100%;"
  >
    <!-- Left Filter & Parking List Drawer -->
    <q-drawer
      v-model="sidebarOpen"
      side="left"
      bordered
      :width="drawerWidth"
      :breakpoint="900"
    >
      <FilterSidebar @close="sidebarOpen = false" />
    </q-drawer>

    <!-- Fullscreen MapLibre Canvas -->
    <MapCanvas class="full-width full-height" />

    <!-- Top Overlay Stack (No hardcoded top offset; SearchTopBar + SpatialAnalysisBar flow cleanly) -->
    <div
      class="absolute-top q-pa-sm column items-start q-gutter-xs pointer-events-none"
      style="z-index: 15;"
    >
      <div class="pointer-events-auto full-width">
        <SearchTopBar
          :show-layers="layersOpen"
          @toggle-sidebar="sidebarOpen = !sidebarOpen"
          @toggle-layers="layersOpen = !layersOpen"
        />
      </div>
      <div class="pointer-events-auto">
        <SpatialAnalysisBar />
      </div>
    </div>

    <!-- Desktop Layer Manager Panel (top-right) -->
    <div
      v-if="layersOpen && !$q.screen.lt.sm"
      class="absolute-top-right q-mr-sm pointer-events-auto"
      style="top: 72px; z-index: 18;"
    >
      <LayerManagerPanel @close="layersOpen = false" />
    </div>

    <!-- Mobile Layer Manager Bottom Sheet -->
    <q-dialog
      v-if="$q.screen.lt.sm"
      v-model="layersOpen"
      position="bottom"
      full-width
    >
      <LayerManagerPanel @close="layersOpen = false" />
    </q-dialog>

    <!-- Desktop Route & Detail Cards -->
    <template v-if="!$q.screen.lt.md">
      <div
        class="absolute-bottom-left q-ma-sm pointer-events-none"
        style="bottom: 34px; left: 8px; z-index: 16;"
      >
        <div class="pointer-events-auto">
          <RoutePlannerCard />
        </div>
      </div>
      <div
        class="absolute-bottom-right q-ma-sm pointer-events-none"
        style="bottom: 32px; right: 44px; z-index: 16;"
      >
        <div class="pointer-events-auto">
          <ParkingDetailSheet />
        </div>
      </div>
    </template>

    <!-- Mobile Unified Bottom Sheet (Parking Detail / Route Plan) -->
    <template v-else>
      <div
        v-if="hasMobileBottomSheet && !parkingStore.isDrawingPolygon && !mapStore.pickingDestinationOnMap"
        class="fixed-bottom bg-white mobile-bottom-sheet q-px-md q-pt-sm"
        style="z-index: 19; max-height: 54dvh; overflow-y: auto;"
      >
        <div class="row justify-center q-mb-xs">
          <div style="width: 36px; height: 4px; border-radius: 2px; background: #cbd5e1;" />
        </div>

        <div
          v-if="parkingStore.selectedPark && mapStore.activeRoutePlan"
          class="row items-center justify-between q-mb-sm"
        >
          <q-btn-toggle
            v-model="mobileSheetTab"
            dense
            unelevated
            rounded
            size="sm"
            toggle-color="primary"
            color="grey-2"
            text-color="grey-8"
            :options="[
              { label: '停車場詳情', value: 'detail' },
              { label: '雙段路線', value: 'route' },
            ]"
          />
          <q-btn
            flat
            round
            dense
            size="sm"
            icon="close"
            color="grey-7"
            @click="closeMobileBottomSheet"
          />
        </div>

        <ParkingDetailSheet
          v-if="parkingStore.selectedPark && (!mapStore.activeRoutePlan || mobileSheetTab === 'detail')"
          embedded
        />
        <RoutePlannerCard
          v-else-if="mapStore.activeRoutePlan"
          embedded
        />
      </div>

      <!-- Mobile Quick Thumb Bar when no bottom sheet is open -->
      <div
        v-else-if="!parkingStore.isDrawingPolygon && !mapStore.pickingDestinationOnMap"
        class="fixed-bottom row justify-center safe-bottom-bar q-px-md pointer-events-none"
        style="z-index: 16; bottom: 30px;"
      >
        <div class="gis-glass-card rounded-borders row items-center q-pa-xs q-gutter-xs pointer-events-auto">
          <q-btn
            dense
            unelevated
            rounded
            size="sm"
            color="primary"
            icon="format_list_bulleted"
            :label="`清單 (${parkingStore.sortedFeatures.length})`"
            class="q-px-sm"
            @click="sidebarOpen = true"
          />
          <q-btn
            dense
            flat
            rounded
            size="sm"
            color="secondary"
            icon="adjust"
            label="環域"
            @click="parkingStore.startBufferMode()"
          />
          <q-btn
            dense
            flat
            rounded
            size="sm"
            color="accent"
            icon="layers"
            label="圖層"
            @click="layersOpen = true"
          />
        </div>
      </div>
    </template>
  </q-page>
</template>

<script setup lang="ts">
import { useQuasar } from 'quasar';
import { computed, onMounted, ref, watch } from 'vue';
import FilterSidebar from '../components/FilterSidebar.vue';
import LayerManagerPanel from '../components/LayerManagerPanel.vue';
import MapCanvas from '../components/MapCanvas.vue';
import ParkingDetailSheet from '../components/ParkingDetailSheet.vue';
import RoutePlannerCard from '../components/RoutePlannerCard.vue';
import SearchTopBar from '../components/SearchTopBar.vue';
import SpatialAnalysisBar from '../components/SpatialAnalysisBar.vue';
import { useLayerStore } from '../stores/layerStore';
import { useMapStore } from '../stores/mapStore';
import { useParkingStore } from '../stores/parkingStore';

const $q = useQuasar();
const mapStore = useMapStore();
const parkingStore = useParkingStore();
const layerStore = useLayerStore();

const sidebarOpen = ref($q.screen.gt.sm);
const layersOpen = ref(false);
const mobileSheetTab = ref<'detail' | 'route'>('detail');

const drawerWidth = computed(() =>
  $q.screen.lt.sm ? Math.min(360, $q.screen.width) : 340,
);

const hasMobileBottomSheet = computed(
  () => Boolean(parkingStore.selectedPark || mapStore.activeRoutePlan),
);

function closeMobileBottomSheet() {
  parkingStore.selectedParkId = null;
  mapStore.clearRoute();
}

watch(
  () => mapStore.activeRoutePlan,
  (plan) => {
    if (plan) {
      mobileSheetTab.value = 'route';
    }
  },
);

watch(
  () => parkingStore.selectedParkId,
  (id) => {
    if (id) {
      mobileSheetTab.value = 'detail';
    }
  },
);

onMounted(async () => {
  await Promise.all([
    parkingStore.loadHealth(),
    parkingStore.fetchParks(),
    layerStore.fetchLayers(),
  ]);

  if (navigator.geolocation) {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords: [number, number] = [pos.coords.longitude, pos.coords.latitude];
        mapStore.userLocation = coords;
        mapStore.routeOrigin = coords;
      },
      () => {
        // Keep default view if permission declined
      },
      { timeout: 3000 },
    );
  }
});
</script>

<style scoped>
.pointer-events-none {
  pointer-events: none;
}
.pointer-events-auto {
  pointer-events: auto;
}
</style>
