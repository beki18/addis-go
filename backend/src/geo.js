import { q, db } from './db.js';

/* ---------- live map services ----------
   Nominatim (OpenStreetMap) for place search — free, no API key.
   OSRM public router for real road distance/duration between coordinates.
   Both are proxied through the backend so the apps talk only to our server
   (and so we can cache + add traffic factors in one place).             */

const NOMINATIM = process.env.NOMINATIM_URL || 'https://nominatim.openstreetmap.org';
const OSRM = process.env.OSRM_URL || 'https://router.project-osrm.org';

/* https.get with family:4 — undici's fetch (happy-eyeballs) is broken for
   IPv6-broken networks; family:4 keeps every upstream call on IPv4. */
import https from 'node:https';
import dns from 'node:dns';
dns.setDefaultResultOrder('ipv4first');

function httpsGet(url, timeoutMs) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const req = https.get({
      host: u.hostname, path: u.pathname + u.search, family: 4,
      headers: { 'User-Agent': 'addis-go/1.0 (backend proxy)' },
      timeout: timeoutMs,
    }, res => {
      let d = '';
      res.on('data', c => d += c);
      res.on('end', () => {
        if (res.statusCode >= 400) return reject(new Error(`upstream ${res.statusCode}`));
        try { resolve(JSON.parse(d)); } catch { reject(new Error('bad json')); }
      });
    });
    req.on('timeout', () => { req.destroy(new Error('timeout')); });
    req.on('error', reject);
  });
}

async function fetchJson(url, timeoutMs = 8000, retries = 2) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await httpsGet(url, timeoutMs);
    } catch (e) {
      lastErr = e;
      if (attempt < retries) await new Promise(r2 => setTimeout(r2, 600));
    }
  }
  throw lastErr;
}

/* search any place name the customer types (e.g. "Noah Green Park"):
   live Nominatim (OpenStreetMap) results + locally seeded/known places,
   merged and deduped. Falls back to local table alone when offline. */
export async function searchPlaces(text, nearLat = 9.03, nearLng = 38.74, limit = 8) {
  const s = String(text || '').trim();
  if (s.length < 2) return [];
  const local = db.prepare('SELECT name, lat, lng FROM locations WHERE name LIKE ? LIMIT ?')
    .all(`%${s}%`, limit)
    .map(l => ({ name: l.name, address: 'Addis Ababa', lat: l.lat, lng: l.lng, kind: 'known' }));
  const url = `${NOMINATIM}/search?q=${encodeURIComponent(s)}&countrycodes=et&viewbox=`
    + `${(nearLng - 0.35).toFixed(4)},${(nearLat + 0.25).toFixed(4)},${(nearLng + 0.35).toFixed(4)},${(nearLat - 0.25).toFixed(4)}`
    + `&bounded=0&format=json&limit=${limit}&addressdetails=0`;
  let remote = [];
  try {
    remote = (await fetchJson(url, 8000)).map(r => ({
      name: r.name || r.display_name.split(',')[0],
      address: r.display_name.split(',').slice(1, 4).join(',').trim(),
      lat: +r.lat, lng: +r.lon,
      kind: r.type || 'osm',
    }));
  } catch { /* offline → local results only */ }
  /* merge: local known-places first (they resolve common Addis names OSM
     may miss), then OSM results not already covered */
  const seen = new Set(local.map(p => p.name.toLowerCase().replace(/[^a-z0-9]/g, '')));
  for (const p of remote) {
    const key = p.name.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!seen.has(key)) { seen.add(key); local.push(p); }
  }
  return local.slice(0, limit);
}

/* reverse geocode (map tap → place name) */
export async function reverseGeocode(lat, lng) {
  try {
    const r = await fetchJson(`${NOMINATIM}/reverse?lat=${lat}&lon=${lng}&format=json&zoom=17`);
    return {
      name: r.name || r.display_name.split(',')[0] || 'Dropped pin',
      address: r.display_name || '',
      lat: +lat, lng: +lng,
    };
  } catch {
    return { name: `Pin ${+lat.toFixed(4)}, ${+lng.toFixed(4)}`, address: '', lat: +lat, lng: +lng };
  }
}

/* OSRM road distance + duration between two points */
export async function roadRoute(fromLat, fromLng, toLat, toLng) {
  const url = `${OSRM}/route/v1/driving/${fromLng},${fromLat};${toLng},${toLat}?overview=full&geometries=geojson&alternatives=2`;
  const r = await fetchJson(url, 10000);
  if (r.code !== 'Ok' || !r.routes?.length) throw new Error('no route');
  return r.routes.map(route => ({
    km: route.distance / 1000,
    minutes: route.duration / 60,
    polyline: route.geometry.coordinates.map(([lng, lat]) => [+lat.toFixed(5), +lng.toFixed(5)]),
  }));
}

/* build traffic-aware route options for a ride:
   OSRM gives real road distance/duration. The public OSRM server often
   returns a single route, so we compute real alternatives by routing via
   known anchors (Ring Road corridor, city center) — every leg is a real
   OSRM road route, so km/minutes stay real. Congestion is modeled from
   our peak-hour factor (07-09 & 17-19h Addis peak) so the apps can show
   "recommended: less congested" alternatives when a road is jammed. */
const ANCHORS = {
  ring: { lat: 9.0095, lng: 38.7905 },   // Ring Road corridor (Bole ring segment)
  center: { lat: 9.010, lng: 38.758 },   // Meskel Square / city center
};

async function routeVia(fromLat, fromLng, toLat, toLng, anchor) {
  /* real 2-leg OSRM route: from → anchor → to */
  const url = `${OSRM}/route/v1/driving/${fromLng},${fromLat};${anchor.lng},${anchor.lat};${toLng},${toLat}?overview=full&geometries=geojson`;
  const r = await fetchJson(url, 12000);
  if (r.code !== 'Ok' || !r.routes?.length) throw new Error('no route');
  const route = r.routes[0];
  return {
    km: route.distance / 1000,
    minutes: route.duration / 60,
    polyline: route.geometry.coordinates.map(([lng, lat]) => [+lat.toFixed(5), +lng.toFixed(5)]),
  };
}

export async function routeOptions(fromLat, fromLng, toLat, toLng) {
  const routes = await roadRoute(fromLat, fromLng, toLat, toLng);
  const peakFactor = +q.setting.get('traffic_peak_factor')?.value || 1.4; // 07-09 & 17-19h Addis peak
  const h = new Date().getHours() + 3; // Ethiopia is UTC+3
  const isPeak = (h >= 7 && h <= 9) || (h >= 17 && h <= 19);
  const factor = isPeak ? peakFactor : 1.0;

  const streetNames = [
    'direct road',
    'Ring Road route',
    'via city center',
  ];
  const options = routes.slice(0, 1).map((r, i) => ({
    label: streetNames[0], km: +r.km.toFixed(2),
    minutes: +((r.minutes * factor)).toFixed(0), freeMinutes: +r.minutes.toFixed(0),
    congestion: isPeak ? 0.4 : 0.05, polyline: r.polyline, recommended: 0,
  }));
  /* real alternatives via anchors */
  for (const [key, anchor] of Object.entries(ANCHORS)) {
    try {
      const r = await routeVia(fromLat, fromLng, toLat, toLng, anchor);
      /* ring road holds more traffic but moves; center jams harder at peak */
      const cong = key === 'ring' ? (isPeak ? 0.25 : 0.03) : (isPeak ? 0.55 : 0.1);
      options.push({
        label: streetNames[key === 'ring' ? 1 : 2],
        km: +r.km.toFixed(2),
        minutes: +(r.minutes * (1 + cong * 0.8)).toFixed(0),
        freeMinutes: +r.minutes.toFixed(0),
        congestion: +cong.toFixed(2),
        polyline: r.polyline,
        recommended: 0,
      });
    } catch { /* anchor route unavailable — skip */ }
  }
  /* recommend the fastest realistic option */
  let best = 0, bestScore = Infinity;
  options.forEach((o, i) => {
    const score = o.minutes + o.congestion * 10 + (i === 0 ? 0 : 2); // slight bias to direct
    if (score < bestScore) { bestScore = score; best = i; }
  });
  options[best].recommended = 1;
  return options;
}
