<template>
  <q-card
    v-if="mapStore.activeRoutePlan"
    :class="embedded ? 'flat no-shadow bg-transparent q-pa-none full-width' : 'gis-glass-card rounded-borders q-pa-sm'"
    :style="embedded ? '' : 'width: 340px; max-width: calc(100vw - 24px);'"
  >
    <div v-if="!embedded" class="row items-center justify-between q-mb-xs">
      <div class="text-caption text-weight-bold text-grey-9 row items-center">
        <q-icon name="alt_route" color="secondary" size="18px" class="q-mr-xs" />
        雙段智慧路徑規劃
      </div>
      <q-btn
        flat
        round
        dense
        size="xs"
        icon="close"
        @click="mapStore.clearRoute()"
      />
    </div>

    <div class="q-gutter-y-xs">
      <div class="row items-center justify-between bg-light-blue-1 q-pa-xs rounded-borders">
        <div class="row items-center q-gutter-xs">
          <q-icon name="directions_car" color="secondary" size="18px" />
          <div>
            <div class="text-caption text-weight-bold text-grey-9">
              開車至停車場
            </div>
            <div class="text-caption text-grey-7" style="font-size: 11px;">
              {{ formatDist(mapStore.activeRoutePlan.driveLeg.distanceMeters) }}
              <span v-if="mapStore.activeRoutePlan.driveLeg.fallback">（直線估算）</span>
            </div>
          </div>
        </div>
        <q-badge
          color="secondary"
          :label="`${mapStore.activeRoutePlan.driveLeg.durationMinutes} 分`"
        />
      </div>

      <div
        v-if="mapStore.activeRoutePlan.walkLeg"
        class="row items-center justify-between bg-teal-1 q-pa-xs rounded-borders"
      >
        <div class="row items-center q-gutter-xs">
          <q-icon name="directions_walk" color="positive" size="18px" />
          <div>
            <div class="text-caption text-weight-bold text-grey-9">
              步行至 {{ mapStore.destinationLabel || '目的地' }}
            </div>
            <div class="text-caption text-grey-7" style="font-size: 11px;">
              {{ formatDist(mapStore.activeRoutePlan.walkLeg.distanceMeters) }}
            </div>
          </div>
        </div>
        <q-badge
          color="positive"
          :label="`${mapStore.activeRoutePlan.walkLeg.durationMinutes} 分`"
        />
      </div>

      <div class="row items-center justify-between q-pt-xs text-caption text-grey-8">
        <span>總預估行程時間</span>
        <span class="text-weight-bold text-primary">
          約 {{ mapStore.activeRoutePlan.totalDurationMinutes }} 分鐘（{{
            formatDist(mapStore.activeRoutePlan.totalDistanceMeters)
          }}）
        </span>
      </div>
    </div>
  </q-card>
</template>

<script setup lang="ts">
import { useMapStore } from '../stores/mapStore';

defineProps<{
  embedded?: boolean;
}>();

const mapStore = useMapStore();

function formatDist(meters: number): string {
  if (meters < 1000) return `${meters} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}
</script>
