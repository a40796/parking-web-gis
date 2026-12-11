<template>
  <div class="column full-height bg-white">
    <!-- Filter Header -->
    <div class="q-pa-md bg-grey-1 border-bottom">
      <div class="row items-center justify-between q-mb-sm">
        <div class="text-subtitle1 text-weight-bold text-grey-9">
          篩選與費率試算
        </div>
        <div class="row items-center q-gutter-xs">
          <q-btn
            flat
            dense
            size="sm"
            color="primary"
            label="重設條件"
            @click="parkingStore.resetFilters()"
          />
          <q-btn
            v-if="$q.screen.lt.md"
            flat
            round
            dense
            size="sm"
            icon="close"
            color="grey-7"
            @click="$emit('close')"
          >
            <q-tooltip>返回地圖</q-tooltip>
          </q-btn>
        </div>
      </div>

      <q-input
        v-model="parkingStore.filters.q"
        dense
        outlined
        clearable
        bg-color="white"
        placeholder="過濾場站名稱或地址..."
        class="q-mb-sm"
        @update:model-value="debouncedFetch"
      >
        <template #prepend>
          <q-icon name="filter_alt" size="18px" />
        </template>
      </q-input>

      <!-- Fee Estimator Duration -->
      <div class="bg-white q-pa-sm rounded-borders" style="border: 1px solid #e2e8f0;">
        <div class="row items-center justify-between text-caption q-mb-xs">
          <span class="text-weight-medium text-grey-8">
            <q-icon name="schedule" color="primary" size="15px" /> 預計停車時數試算
          </span>
          <span class="text-weight-bold text-primary">
            {{ parkingStore.estimatedHours }} 小時
          </span>
        </div>
        <q-slider
          v-model="parkingStore.estimatedHours"
          :min="0.5"
          :max="12"
          :step="0.5"
          color="primary"
          dense
        />
      </div>

      <!-- Expandable Advanced Filters -->
      <q-expansion-item
        dense
        label="進階條件（費率 / 限高 / 充電樁 / 車位）"
        header-class="text-caption text-weight-bold text-grey-8 q-px-none q-mt-xs"
      >
        <div class="q-pt-xs q-gutter-y-sm">
          <div>
            <div class="row justify-between text-caption">
              <span>最低剩餘車位</span>
              <span class="text-weight-bold">{{ parkingStore.filters.minAvailable }} 格</span>
            </div>
            <q-slider
              v-model="parkingStore.filters.minAvailable"
              :min="0"
              :max="100"
              :step="5"
              dense
              color="positive"
              @change="parkingStore.fetchParks()"
            />
          </div>

          <div>
            <div class="row justify-between text-caption">
              <span>最高每小時費率</span>
              <span class="text-weight-bold">
                {{
                  parkingStore.filters.maxHourlyRate >= 150
                    ? '不限'
                    : `$${parkingStore.filters.maxHourlyRate}/時`
                }}
              </span>
            </div>
            <q-slider
              v-model="parkingStore.filters.maxHourlyRate"
              :min="20"
              :max="150"
              :step="10"
              dense
              color="secondary"
              @change="parkingStore.fetchParks()"
            />
          </div>

          <q-select
            v-model="parkingStore.filters.minHeightCm"
            dense
            outlined
            emit-value
            map-options
            label="車輛限高需求"
            :options="heightOptions"
            @update:model-value="parkingStore.fetchParks()"
          />

          <div class="row q-gutter-xs">
            <q-chip
              v-model:selected="parkingStore.filters.hasEv"
              clickable
              dense
              color="light-blue-1"
              text-color="light-blue-9"
              icon="ev_station"
              @update:selected="parkingStore.fetchParks()"
            >
              EV充電樁
            </q-chip>
            <q-chip
              v-model:selected="parkingStore.filters.hasDisabled"
              clickable
              dense
              color="teal-1"
              text-color="teal-9"
              icon="accessible"
              @update:selected="parkingStore.fetchParks()"
            >
              無障礙
            </q-chip>
            <q-chip
              v-model:selected="parkingStore.filters.is24h"
              clickable
              dense
              color="indigo-1"
              text-color="indigo-9"
              icon="all_inclusive"
              @update:selected="parkingStore.fetchParks()"
            >
              24小時
            </q-chip>
          </div>
        </div>
      </q-expansion-item>

      <!-- Sort Selector -->
      <div class="row items-center justify-between q-mt-sm">
        <span class="text-caption text-grey-7">
          共 {{ parkingStore.sortedFeatures.length }} 筆結果
        </span>
        <q-btn-toggle
          v-model="parkingStore.sortMode"
          dense
          unelevated
          size="xs"
          toggle-color="primary"
          color="grey-3"
          text-color="grey-8"
          :options="[
            { label: '推薦', value: 'recommended' },
            { label: '距離', value: 'distance' },
            { label: '最省', value: 'fee' },
            { label: '空位', value: 'available' },
          ]"
        />
      </div>
    </div>

    <!-- Parking List -->
    <q-scroll-area class="col">
      <div v-if="parkingStore.loading" class="q-pa-lg text-center">
        <q-spinner-dots color="primary" size="32px" />
        <div class="text-caption text-grey-6 q-mt-xs">PostGIS 空間查詢中...</div>
      </div>

      <div
        v-else-if="parkingStore.sortedFeatures.length === 0"
        class="q-pa-lg text-center text-grey-6"
      >
        <q-icon name="directions_car" size="42px" color="grey-4" />
        <div class="text-body2 q-mt-sm">此範圍或條件下無符合的停車場</div>
        <q-btn
          flat
          dense
          color="primary"
          label="清除篩選或擴大搜尋"
          class="q-mt-xs"
          @click="parkingStore.resetFilters()"
        />
      </div>

      <q-list v-else separator>
        <q-item
          v-for="item in parkingStore.sortedFeatures"
          :key="item.properties.id"
          clickable
          v-ripple
          :active="parkingStore.selectedParkId === item.properties.id"
          active-class="bg-teal-1"
          @click="selectLot(item)"
        >
          <q-item-section>
            <q-item-label class="text-weight-bold text-grey-9 row items-center no-wrap">
              <span class="ellipsis">{{ item.properties.name }}</span>
            </q-item-label>
            <q-item-label caption class="ellipsis">
              {{ item.properties.address || item.properties.city }}
            </q-item-label>
            <div class="row items-center q-gutter-xs q-mt-xs">
              <q-badge
                :color="statusColor(item.properties.availability_status)"
                :label="availText(item)"
              />
              <q-badge outline color="secondary" :label="`$${item.properties.hourly_rate}/時`" />
              <q-badge
                color="indigo-1"
                text-color="indigo-9"
                :label="`預估 $${estimateFee(item)}`"
              />
              <q-icon
                v-if="item.properties.has_ev_charging"
                name="ev_station"
                color="light-blue-7"
                size="16px"
              >
                <q-tooltip>附設充電樁 ({{ item.properties.ev_spaces }})</q-tooltip>
              </q-icon>
              <q-icon
                v-if="item.properties.has_disabled_spots"
                name="accessible"
                color="teal-7"
                size="16px"
              />
            </div>
          </q-item-section>
          <q-item-section side top>
            <div
              v-if="item.properties.distance_meters !== null"
              class="text-caption text-weight-bold text-primary"
            >
              {{ formatDist(item.properties.distance_meters) }}
            </div>
            <div class="text-caption text-grey-6" style="font-size: 11px;">
              {{ typeLabel(item.properties.parking_type) }}
            </div>
          </q-item-section>
        </q-item>
      </q-list>
    </q-scroll-area>
  </div>
</template>

<script setup lang="ts">
import { useQuasar } from 'quasar';
import { estimateParkingFee } from '../services/feeCalculator';
import { useMapStore } from '../stores/mapStore';
import { useParkingStore } from '../stores/parkingStore';
import type { ParkFeature } from '../types/gis';

const emit = defineEmits<{ (e: 'close'): void }>();

const $q = useQuasar();
const mapStore = useMapStore();
const parkingStore = useParkingStore();

const heightOptions = [
  { label: '不限車高', value: 0 },
  { label: '160 cm 以上（一般轎車）', value: 160 },
  { label: '185 cm 以上（休旅車 SUV）', value: 185 },
  { label: '205 cm 以上（箱型/高頂車）', value: 205 },
];

let searchTimer: ReturnType<typeof setTimeout> | null = null;
function debouncedFetch() {
  if (searchTimer) clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    void parkingStore.fetchParks();
  }, 300);
}

function selectLot(item: ParkFeature) {
  parkingStore.selectedParkId = item.properties.id;
  mapStore.requestFlyTo(item.geometry.coordinates, Math.max(mapStore.zoom, 15.2));
  if ($q.screen.lt.md) {
    emit('close');
  }
}

function estimateFee(item: ParkFeature): number {
  return estimateParkingFee(
    item.properties.hourly_rate,
    item.properties.max_daily_rate,
    parkingStore.estimatedHours,
  );
}

function statusColor(status: string): string {
  if (status === 'available') return 'positive';
  if (status === 'limited') return 'warning';
  if (status === 'full') return 'negative';
  return 'grey-6';
}

function availText(item: ParkFeature): string {
  const a = item.properties.available_spaces;
  if (a === null) return `總位 ${item.properties.total_spaces}`;
  if (a === 0) return '已滿位';
  return `剩 ${a}/${item.properties.total_spaces}`;
}

function formatDist(meters: number): string {
  if (meters < 1000) return `${meters} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

function typeLabel(t: string): string {
  if (t === 'underground') return '地下';
  if (t === 'indoor') return '立體';
  if (t === 'mechanical') return '機械';
  return '平面';
}
</script>
