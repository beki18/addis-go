import { cachedSetting } from './estimate.js';

/** Straight-line distance with a road-network factor, in kilometres. */
export function kmBetween(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dy = (lat1 - lat2) * 111.0;
  const dx = (lng1 - lng2) * 109.6;
  return Math.sqrt(dy * dy + dx * dx) * 1.35;
}

/** Average city driving speed in Addis, km/h. */
export const CITY_SPEED_KMH = 22;

export function minutesFor(km: number): number {
  return Math.max(4, Math.round((km / CITY_SPEED_KMH) * 60));
}

/** Fare for a distance, rounded to the nearest 10 birr. Uses live admin pricing. */
export function fareFor(km: number): number {
  const base = Number(cachedSetting('estimate_base'));
  const perKm = Number(cachedSetting('estimate_per_km'));
  return Math.round((base + perKm * km) / 10) * 10;
}

export function minOfferBirr(): number {
  return Number(cachedSetting('min_offer_birr'));
}
