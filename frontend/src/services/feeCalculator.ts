import type { ParkFeature, SortMode } from '../types/gis';

export function estimateParkingFee(
  hourlyRate: number,
  maxDailyRate: number | null,
  durationHours: number,
): number {
  if (durationHours <= 0 || hourlyRate <= 0) return 0;
  // Bill in 30-minute increments rounded up, common in Taiwan public parking lots
  const halfHours = Math.ceil(durationHours * 2);
  const rawCost = Math.round((halfHours / 2) * hourlyRate);
  if (maxDailyRate !== null && maxDailyRate > 0) {
    const days = Math.floor(durationHours / 24);
    const remainderHours = durationHours - days * 24;
    const remHalfHours = Math.ceil(remainderHours * 2);
    const remCost = Math.min(
      maxDailyRate,
      Math.round((remHalfHours / 2) * hourlyRate),
    );
    return days * maxDailyRate + remCost;
  }
  return rawCost;
}

export function computeCompositeScore(
  feature: ParkFeature,
  durationHours: number,
): number {
  const p = feature.properties;
  const distKm = (p.distance_meters ?? 1000) / 1000;
  const estimatedFee = estimateParkingFee(
    p.hourly_rate,
    p.max_daily_rate,
    durationHours,
  );
  const avail = p.available_spaces ?? 0;

  // Higher score = better match (penalize distance & fee, reward availability)
  const availBonus = avail === 0 ? -60 : Math.min(avail, 120) * 0.45;
  const distPenalty = distKm * 18;
  const feePenalty = estimatedFee * 0.12;
  const evBonus = p.has_ev_charging ? 3 : 0;

  return Number((100 + availBonus + evBonus - distPenalty - feePenalty).toFixed(2));
}

export function sortParkFeatures(
  features: ParkFeature[],
  sortMode: SortMode,
  durationHours: number,
): ParkFeature[] {
  const copy = [...features];
  copy.sort((a, b) => {
    if (sortMode === 'distance') {
      return (
        (a.properties.distance_meters ?? Number.MAX_SAFE_INTEGER) -
        (b.properties.distance_meters ?? Number.MAX_SAFE_INTEGER)
      );
    }
    if (sortMode === 'fee') {
      const feeA = estimateParkingFee(
        a.properties.hourly_rate,
        a.properties.max_daily_rate,
        durationHours,
      );
      const feeB = estimateParkingFee(
        b.properties.hourly_rate,
        b.properties.max_daily_rate,
        durationHours,
      );
      return feeA - feeB;
    }
    if (sortMode === 'available') {
      return (b.properties.available_spaces ?? -1) - (a.properties.available_spaces ?? -1);
    }
    return (
      computeCompositeScore(b, durationHours) -
      computeCompositeScore(a, durationHours)
    );
  });
  return copy;
}
