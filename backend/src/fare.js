import { q, db } from './db.js';

/* ============ dynamic fare engine ============
   The customer never names a price — they pick a car category and the
   system prices the trip. The estimate is the anchor drivers bid around.

   final = max(min_fare, (base + per_km × km) × factors)
   factors (multiplicative, each independently admin-tunable):
     - peak hours   (07:00–09:30, 16:30–19:30 local) × peak_multiplier
     - night        (21:00–05:00)                      × night_multiplier
     - congestion   (OSRM route congestion 0..1)        × (1 + congestion_weight × congestion)
     - demand       (open requests / online drivers)    × 1 + 0.3 × pressure, capped at demand_cap
   The result is rounded to the nearest 5 ETB so bids stay human.      */

const num = (key, dflt) => {
  const v = Number(q.setting.get(key)?.value);
  return Number.isFinite(v) ? v : dflt;
};
const r5 = v => Math.round(v / 5) * 5;

const isPeak = () => {
  const h = new Date().getHours() + new Date().getMinutes() / 60;
  return (h >= 7 && h <= 9.5) || (h >= 16.5 && h <= 19.5);
};
const isNight = () => {
  const h = new Date().getHours();
  return h >= 21 || h < 5;
};

/* demand pressure: how many open requests are chasing each online
   verified driver, computed over the request's pick-up zone. Pressure
   0 → multiplier 1; pressure 1 (one request per driver) → 1.3. */
function demandFactor(lat, lng, radiusKm) {
  const online = db.prepare(`SELECT COUNT(*) c FROM drivers
     WHERE verified=1 AND online=1 AND lat IS NOT NULL AND lng IS NOT NULL`).get().c;
  if (!online) return 1;                 // no drivers at all → flat (noDrivers flag handles UX)
  const searching = db.prepare(`SELECT COUNT(*) c FROM ride_requests WHERE status='searching'`).get().c;
  const pressure = searching / online;   // >1 means requests queue up
  return Math.min(1 + 0.3 * pressure, num('demand_cap', 1.3));
}

/* the engine. catKey: category, km/minutes: route, congestion: 0..1,
   lat/lng: pick-up (for demand zone). Returns full breakdown so the
   customer app can show WHY the price moved — transparency by design. */
export function computeFare({ catKey, km, minutes, congestion = 0, lat = null, lng = null }) {
  const cat = q.category.get(catKey) || q.category.get('economy');
  const peak = isPeak() ? num('peak_multiplier', 1.25) : 1;
  const night = isNight() ? num('night_multiplier', 1.15) : 1;
  const cong = 1 + num('congestion_weight', 0.3) * Math.max(0, Math.min(1, congestion));
  const demand = lat != null ? demandFactor(lat, lng, geoKm()) : 1;
  const factors = +(peak * night * cong * demand).toFixed(3);
  const raw = cat.base + cat.per_km * km;
  const final = Math.max(cat.min_fare, r5(raw * factors));
  return {
    estimate: final,
    breakdown: {
      category: cat.key, categoryName: cat.name, icon: cat.icon,
      base: cat.base, perKm: cat.per_km, km: +km.toFixed(2),
      factors: {
        peak: peak !== 1 ? peak : null,
        night: night !== 1 ? night : null,
        congestion: +cong.toFixed(3),
        demand: +demand.toFixed(3),
      },
      combinedFactor: factors,
      beforeFactors: r5(raw),
      minFareApplied: final === cat.min_fare,
    },
  };
}

function geoKm() {
  const v = Number(q.setting.get('geofence_km')?.value);
  return Number.isFinite(v) ? v : 5;
}

export const fareSettings = () => ({
  peak_multiplier: num('peak_multiplier', 1.25),
  night_multiplier: num('night_multiplier', 1.15),
  congestion_weight: num('congestion_weight', 0.3),
  demand_cap: num('demand_cap', 1.3),
});
