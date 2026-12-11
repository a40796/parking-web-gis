<template>
  <q-card
    class="gis-glass-card rounded-borders q-pa-sm"
    :style="$q.screen.lt.sm ? 'width: auto; max-width: calc(100vw - 24px);' : 'min-width: 280px; max-width: 380px;'"
  >
    <div class="row items-center justify-between q-gutter-xs no-wrap">
      <div class="row items-center q-gutter-xs no-wrap">
        <q-badge color="primary" :label="modeLabel" />
        <span class="text-caption text-weight-bold text-grey-9">
          <template v-if="compact">
            {{ parkingStore.summary.totalLots }} 場站 · {{ parkingStore.summary.availableSpaces }} 空位
          </template>
          <template v-else>
            空間統計摘要
          </template>
        </span>
      </div>
      <div class="row items-center no-wrap">
        <q-btn
          v-if="!compact"
          flat
          dense
          size="xs"
          icon="download"
          color="primary"
          label="匯出 GeoJSON"
          @click="exportData"
        />
        <q-btn
          v-if="$q.screen.lt.sm"
          flat
          round
          dense
          size="xs"
          :icon="expanded ? 'expand_less' : 'expand_more'"
          color="grey-7"
          @click="expanded = !expanded"
        />
      </div>
    </div>

    <template v-if="!compact">
      <!-- Summary Metrics -->
      <div class="row q-col-gutter-xs text-center q-my-xs">
        <div class="col-3 bg-grey-1 rounded-borders q-pa-xs">
          <div class="text-subtitle2 text-weight-bold text-primary">
            {{ parkingStore.summary.totalLots }}
          </div>
          <div class="text-caption text-grey-7" style="font-size: 11px;">場站數</div>
        </div>
        <div class="col-3 bg-grey-1 rounded-borders q-pa-xs">
          <div class="text-subtitle2 text-weight-bold text-positive">
            {{ parkingStore.summary.availableSpaces }}
          </div>
          <div class="text-caption text-grey-7" style="font-size: 11px;">剩餘車位</div>
        </div>
        <div class="col-3 bg-grey-1 rounded-borders q-pa-xs">
          <div class="text-subtitle2 text-weight-bold text-secondary">
            ${{ parkingStore.summary.avgHourlyRate }}
          </div>
          <div class="text-caption text-grey-7" style="font-size: 11px;">均價/時</div>
        </div>
        <div class="col-3 bg-grey-1 rounded-borders q-pa-xs">
          <div class="text-subtitle2 text-weight-bold text-grey-9">
            {{ parkingStore.summary.queryAreaSqKm ?? '-' }}
          </div>
          <div class="text-caption text-grey-7" style="font-size: 11px;">面積 km²</div>
        </div>
      </div>

      <!-- Buffer Radius Slider -->
      <div v-if="parkingStore.spatialMode === 'buffer'" class="q-mt-sm q-px-xs">
        <div class="row items-center justify-between text-caption">
          <span class="text-grey-8">環域半徑（點擊地圖可移動圓心）</span>
          <span class="text-weight-bold text-secondary">
            {{ parkingStore.bufferRadiusMeters }} m
          </span>
        </div>
        <q-slider
          v-model="parkingStore.bufferRadiusMeters"
          :min="200"
          :max="3000"
          :step="100"
          color="secondary"
          dense
          @change="parkingStore.fetchParks()"
        />
      </div>

      <div
        v-else-if="parkingStore.spatialMode === 'polygon' && parkingStore.drawnPolygon"
        class="row items-center justify-between q-mt-xs"
      >
        <span class="text-caption text-grey-7">已套用 PostGIS 多邊形 ST_Within 查詢</span>
        <q-btn
          flat
          dense
          size="xs"
          color="negative"
          label="清除重繪"
          @click="parkingStore.startPolygonDraw()"
        />
      </div>
    </template>
  </q-card>
</template>

<script setup lang="ts">
import { useQuasar } from 'quasar';
import { computed, ref } from 'vue';
import { useParkingStore } from '../stores/parkingStore';

const $q = useQuasar();
const parkingStore = useParkingStore();
const expanded = ref(false);

const compact = computed(() => $q.screen.lt.sm && !expanded.value);

const modeLabel = computed(() => {
  switch (parkingStore.spatialMode) {
    case 'buffer':
      return 'Buffer 環域';
    case 'polygon':
      return 'Polygon 框選';
    case 'bbox':
      return '視窗即時';
    default:
      return '全域檢視';
  }
});

async function exportData() {
  try {
    await parkingStore.exportCurrentGeoJson();
    $q.notify({ type: 'positive', message: '已匯出目前空間查詢結果 GeoJSON' });
  } catch {
    $q.notify({ type: 'negative', message: 'GeoJSON 匯出失敗' });
  }
}
</script>
