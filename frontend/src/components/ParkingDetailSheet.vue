<template>
  <q-card
    v-if="park"
    :class="embedded ? 'flat no-shadow bg-transparent q-pa-none full-width' : 'gis-glass-card rounded-borders q-pa-md'"
    :style="embedded ? '' : 'width: 360px; max-width: calc(100vw - 32px);'"
  >
    <div class="row items-start justify-between no-wrap q-mb-xs">
      <div class="col q-pr-sm">
        <div class="text-subtitle1 text-weight-bold text-grey-9">
          {{ park.properties.name }}
        </div>
        <div class="text-caption text-grey-7">
          {{ park.properties.address || '無詳細地址' }}
        </div>
      </div>
      <q-btn
        flat
        round
        dense
        size="sm"
        icon="close"
        @click="parkingStore.selectedParkId = null"
      />
    </div>

    <!-- Availability Progress -->
    <div class="bg-grey-1 q-pa-sm rounded-borders q-my-sm">
      <div class="row items-center justify-between text-caption q-mb-xs">
        <span class="text-weight-medium">即時車位狀況</span>
        <span class="text-weight-bold" :class="availTextClass">
          {{
            park.properties.available_spaces !== null
              ? `剩餘 ${park.properties.available_spaces} / 總車位 ${park.properties.total_spaces}`
              : `總車位 ${park.properties.total_spaces}（無即時回報）`
          }}
        </span>
      </div>
      <q-linear-progress
        rounded
        size="8px"
        :value="availRatio"
        :color="availBarColor"
      />
    </div>

    <!-- Specs Chips -->
    <div class="row q-gutter-xs q-mb-sm">
      <q-chip dense size="sm" color="grey-2" icon="apartment">
        {{ typeLabel }}
      </q-chip>
      <q-chip dense size="sm" color="grey-2" icon="height">
        {{
          park.properties.height_limit_cm
            ? `限高 ${park.properties.height_limit_cm} cm`
            : '無限高'
        }}
      </q-chip>
      <q-chip
        v-if="park.properties.has_ev_charging"
        dense
        size="sm"
        color="light-blue-1"
        text-color="light-blue-9"
        icon="ev_station"
      >
        EV 充電 {{ park.properties.ev_spaces }} 格
      </q-chip>
      <q-chip
        v-if="park.properties.has_disabled_spots"
        dense
        size="sm"
        color="teal-1"
        text-color="teal-9"
        icon="accessible"
      >
        無障礙 {{ park.properties.disabled_spaces }} 格
      </q-chip>
      <q-chip
        v-if="park.properties.is_24h"
        dense
        size="sm"
        color="indigo-1"
        text-color="indigo-9"
        icon="schedule"
      >
        24H 營業
      </q-chip>
    </div>

    <!-- Fee Details -->
    <div class="q-pa-sm rounded-borders q-mb-sm" style="border: 1px solid #e2e8f0;">
      <div class="row items-center justify-between q-mb-xs">
        <span class="text-caption text-grey-7">費率說明</span>
        <span class="text-caption text-weight-bold text-primary">
          停 {{ parkingStore.estimatedHours }} 小時預估 ${{ estimatedCost }}
        </span>
      </div>
      <div class="text-caption text-grey-9">
        {{ park.properties.fare_description || `每小時 $${park.properties.hourly_rate} 元` }}
      </div>
      <div class="text-caption text-grey-6 q-mt-xs">
        營業時間：{{ park.properties.service_time || '依現場公告' }} ｜ 資料來源：{{
          park.properties.source.toUpperCase()
        }}
      </div>
    </div>

    <!-- Actions -->
    <div class="row q-gutter-xs">
      <q-btn
        unelevated
        dense
        color="secondary"
        icon="directions"
        label="規劃開車路線"
        class="col"
        :loading="planningRoute"
        @click="planRouteToPark"
      />
      <q-btn
        outline
        dense
        color="positive"
        icon="flag"
        label="設步行目的地"
        @click="pickDestination"
      />
    </div>
  </q-card>
</template>

<script setup lang="ts">
import { useQuasar } from 'quasar';
import { computed, ref, watch } from 'vue';
import { estimateParkingFee } from '../services/feeCalculator';
import { parkingApi } from '../services/parkingApi';
import { useMapStore } from '../stores/mapStore';
import { useParkingStore } from '../stores/parkingStore';

const $q = useQuasar();
defineProps<{
  embedded?: boolean;
}>();
const mapStore = useMapStore();
const parkingStore = useParkingStore();
const planningRoute = ref(false);

const park = computed(() => parkingStore.selectedPark);

const availRatio = computed(() => {
  if (!park.value || park.value.properties.available_spaces === null) return 0;
  if (park.value.properties.total_spaces <= 0) return 0;
  return Math.min(
    1,
    park.value.properties.available_spaces / park.value.properties.total_spaces,
  );
});

const availBarColor = computed(() => {
  const s = park.value?.properties.availability_status;
  if (s === 'available') return 'positive';
  if (s === 'limited') return 'warning';
  if (s === 'full') return 'negative';
  return 'grey-5';
});

const availTextClass = computed(() => `text-${availBarColor.value}`);

const estimatedCost = computed(() => {
  if (!park.value) return 0;
  return estimateParkingFee(
    park.value.properties.hourly_rate,
    park.value.properties.max_daily_rate,
    parkingStore.estimatedHours,
  );
});

const typeLabel = computed(() => {
  const t = park.value?.properties.parking_type;
  if (t === 'underground') return '地下停車場';
  if (t === 'indoor') return '立體停車場';
  if (t === 'mechanical') return '機械塔式';
  return '平面停車場';
});

async function planRouteToPark() {
  if (!park.value) return;
  planningRoute.value = true;
  try {
    const origin =
      mapStore.routeOrigin ??
      mapStore.userLocation ??
      mapStore.center;
    const parkingCoords = park.value.geometry.coordinates;
    const plan = await parkingApi.planRoute(
      mapStore.routeDestination
        ? {
            origin,
            parking: parkingCoords,
            destination: mapStore.routeDestination,
          }
        : {
            origin,
            parking: parkingCoords,
          },
    );
    mapStore.activeRoutePlan = plan;
  } catch {
    $q.notify({ type: 'negative', message: '路線規劃失敗，請稍後再試' });
  } finally {
    planningRoute.value = false;
  }
}

function pickDestination() {
  mapStore.pickingDestinationOnMap = true;
  $q.notify({
    type: 'info',
    message: '請在地圖上點擊您的最終步行目的地',
  });
}

// Automatically re-plan dual route if user picks a destination while a lot is selected
watch(
  () => mapStore.routeDestination,
  (dest) => {
    if (dest && park.value && mapStore.activeRoutePlan) {
      void planRouteToPark();
    }
  },
);
</script>
