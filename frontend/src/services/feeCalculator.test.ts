import { describe, expect, it } from 'vitest';
import type { ParkFeature } from '../types/gis';
import { estimateParkingFee, sortParkFeatures } from './feeCalculator';

function mockLot(
  id: string,
  distance: number,
  hourlyRate: number,
  maxDailyRate: number | null,
  available: number,
): ParkFeature {
  return {
    type: 'Feature',
    id,
    geometry: { type: 'Point', coordinates: [121.56, 25.03] },
    properties: {
      id,
      source: 'mock',
      city: 'Taipei',
      name: id,
      address: '',
      parking_type: 'underground',
      total_spaces: 200,
      available_spaces: available,
      ev_spaces: 0,
      disabled_spaces: 2,
      height_limit_cm: 200,
      hourly_rate: hourlyRate,
      max_daily_rate: maxDailyRate,
      fare_description: '',
      service_time: '00:00-24:00',
      is_24h: true,
      has_ev_charging: false,
      has_disabled_spots: true,
      availability_status: available > 20 ? 'available' : 'full',
      updated_at: new Date().toISOString(),
      distance_meters: distance,
    },
  };
}

describe('feeCalculator', () => {
  it('computes 30-minute rounded parking fee with daily cap', () => {
    expect(estimateParkingFee(40, 200, 2.5)).toBe(100);
    expect(estimateParkingFee(40, 200, 8)).toBe(200);
    expect(estimateParkingFee(40, 200, 26)).toBe(280);
  });

  it('sorts parking lots by fee, distance, availability, and recommendation', () => {
    const cheapFar = mockLot('cheap', 1500, 20, 120, 60);
    const closeFull = mockLot('full', 100, 50, 300, 0);
    const balanced = mockLot('balanced', 300, 30, 180, 90);

    const byDist = sortParkFeatures([cheapFar, closeFull, balanced], 'distance', 2);
    expect(byDist[0]?.id).toBe('full');

    const byFee = sortParkFeatures([cheapFar, closeFull, balanced], 'fee', 2);
    expect(byFee[0]?.id).toBe('cheap');

    const byRec = sortParkFeatures([cheapFar, closeFull, balanced], 'recommended', 2);
    expect(byRec[0]?.id).toBe('balanced');
  });
});
