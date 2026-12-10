import crypto from 'node:crypto';
import { Router } from 'express';
import { q, db } from '../db.js';
import { sendSMS, issueOtp, checkOtp, tokenFor, authMiddleware, role } from '../auth.js';
import { searchPlaces, reverseGeocode, routeOptions } from '../geo.js';
import { events } from '../events.js';
import { computeFare } from '../fare.js';

export const api = Router();

const wrap = fn => (req, res) => { Promise.resolve(fn(req, res)).catch(e => { console.error(e); res.status(500).json({ error: 'server error' }); }); };

/* ============ helpers ============ */
/* legacy flat fare — kept only for admin sanity displays */
const fare = km => {
  const base = +q.setting.get('estimate_base').value, per = +q.setting.get('estimate_per_km').value;
  return Math.round((base + per * km) / 10) * 10;
};
/* haversine distance in km between two {lat,lng} — real spherical distance */
const kmBetween = (a, b) => {
  const R = 6371;
  const dLat = (a.lat - b.lat) * Math.PI / 180, dLng = (a.lng - b.lng) * Math.PI / 180;
  const la1 = a.lat * Math.PI / 180, la2 = b.lat * Math.PI / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};
/* geofence: service radius in km around a customer pick-up.
   Only drivers within this radius receive the request; set by admin in Settings. */
const geoKm = () => {
  const row = q.setting.get('geofence_km');
  const v = row ? Number(row.value) : NaN;
  return Number.isFinite(v) && v >= 1 && v <= 20 ? v : 5;
};
const pubUser = u => ({ id: u.id, phone: u.phone, name: u.name, role: u.role, rating: u.rating, trips: u.trips_done, fayda: !!u.fayda });

/* ============ map search: any place the customer types ============ */
api.get('/places/search', wrap(async (req, res) => {
  const text = String(req.query.q || '');
  const lat = +req.query.lat || 9.03, lng = +req.query.lng || 38.74;
  res.json({ places: await searchPlaces(text, lat, lng) });
}));

api.get('/places/reverse', wrap(async (req, res) => {
  const lat = +req.query.lat, lng = +req.query.lng;
  if (!isFinite(lat) || !isFinite(lng)) return res.status(400).json({ error: 'lat/lng required' });
  res.json(await reverseGeocode(lat, lng));
}));

/* popular shortcuts for the search screen */
api.get('/places/popular', (req, res) => res.json(q.locs.all()));

/* car categories the customer can choose (public) */
api.get('/categories', (req, res) => res.json({ categories: q.categories.all() }));

/* estimate between two arbitrary map points: real OSRM route + alternatives,
   priced PER CAR CATEGORY with the full dynamic-fare breakdown */
api.post('/estimate', wrap(async (req, res) => {
  const { from, to } = req.body || {};
  const f = { lat: +from?.lat, lng: +from?.lng, name: from?.name };
  const t = { lat: +to?.lat, lng: +to?.lng, name: to?.name };
  if (!isFinite(f.lat) || !isFinite(f.lng) || !isFinite(t.lat) || !isFinite(t.lng))
    return res.status(400).json({ error: 'from/to must be {lat,lng,name}' });
  if (kmBetween(f, t) < 0.15) return res.status(400).json({ error: 'pick-up and drop-off are the same place' });
  let options;
  try { options = await routeOptions(f.lat, f.lng, t.lat, t.lng); }
  catch { options = [{ label: 'direct route', km: +kmBetween(f, t).toFixed(2), minutes: Math.round(kmBetween(f, t) / 22 * 60), congestion: 0, polyline: [[f.lat, f.lng], [t.lat, t.lng]], recommended: 1 }]; }
  const best = options.find(o => o.recommended) || options[0];
  /* price every category for this route so the customer can compare */
  const perCategory = {};
  for (const c of q.categories.all()) {
    const { estimate, breakdown } = computeFare({
      catKey: c.key, km: best.km, minutes: best.minutes,
      congestion: best.congestion, lat: f.lat, lng: f.lng,
    });
    perCategory[c.key] = { estimate, breakdown };
  }
  res.json({ km: best.km, minutes: best.minutes, options, perCategory });
}));

/* ============ customer & driver phone+OTP auth ============ */
api.post('/auth/request-otp', wrap(async (req, res) => {
  const phone = String(req.body?.phone || '').replace(/[^0-9+]/g, '');
  if (phone.replace(/\D/g, '').length < 9) return res.status(400).json({ error: 'invalid phone' });
  const existing = q.userByPhone.get(phone);
  const purpose = existing ? 'login' : 'register';
  const code = issueOtp(phone, purpose);
  await sendSMS(phone, `Addis Go code: ${code}`);
  res.json({ ok: true, purpose, devCode: process.env.NODE_ENV === 'production' ? undefined : code });
}));

api.post('/auth/verify-otp', wrap((req, res) => {
  const { phone, code } = req.body || {};
  const purpose = q.userByPhone.get(String(phone)) ? 'login' : 'register';
  const r = checkOtp(String(phone), String(code), purpose);
  if (!r.ok) return res.status(400).json({ error: r.msg });
  let u = q.userByPhone.get(String(phone));
  const registered = !!u;
  if (!u) {
    db.prepare("INSERT INTO users (role, phone) VALUES ('customer', ?)").run(String(phone));
    u = q.userByPhone.get(String(phone));
  }
  res.json({ token: tokenFor(u), registered, mustComplete: registered ? false : 'profile', user: pubUser(u) });
}));

api.post('/auth/complete-profile', authMiddleware, wrap((req, res) => {
  const { name, fayda } = req.body || {};
  if (!name || String(name).trim().length < 2) return res.status(400).json({ error: 'name required' });
  let f = String(fayda || '').replace(/\D/g, '');
  if (f && f.length !== 12) return res.status(400).json({ error: 'Fayda must be 12 digits' });
  db.prepare('UPDATE users SET name=?, fayda=? WHERE id=?').run(String(name).trim(), f || null, req.user.uid);
  res.json({ ok: true, user: pubUser(q.userById.get(req.user.uid)) });
}));

api.get('/me', authMiddleware, wrap((req, res) => {
  const u = req.user.row;
  const out = { user: pubUser(u) };
  if (u.role === 'driver') {
    out.driver = q.driverProfile.get(u.id) || null;
    if (out.driver) {
      const sub = db.prepare('SELECT * FROM subscriptions WHERE driver_id=? ORDER BY id DESC LIMIT 1').get(u.id);
      out.subscription = sub || null;
      out.subscriptionActive = !!(sub && new Date(sub.expires_at + 'Z') > new Date() && sub.driver_id === u.id);
    }
  }
  res.json(out);
}));

/* ============ driver registration ============ */
api.post('/driver/apply', authMiddleware, role('customer'), wrap((req, res) => {
  const { name, fayda, licenseNo, plate, category, photos, video } = req.body || {};
  const f = String(fayda || '').replace(/\D/g, '');
  if (!name) return res.status(400).json({ error: 'name required' });
  if (f.length !== 12) return res.status(400).json({ error: 'Fayda is mandatory for drivers (12 digits)' });
  if (!licenseNo) return res.status(400).json({ error: 'license number required' });
  if (!plate) return res.status(400).json({ error: 'plate required' });
  const cat = q.category.get(String(category || ''));
  if (!cat || !cat.active) return res.status(400).json({ error: 'pick your car category (GET /api/categories)' });
  if (!Array.isArray(photos) || photos.length < 2) return res.status(400).json({ error: 'at least 2 car photos required' });

  const ai = aiVehicleCheck(plate, photos, video);
  if (ai.status === 'fail') return res.status(400).json({ error: 'AI check failed: plate not detected on the car. Re-shoot photos.', ai });

  db.prepare("UPDATE users SET name=?, fayda=?, role='driver' WHERE id=?").run(name, f, req.user.uid);
  db.prepare(`INSERT INTO drivers (user_id, license_no, license_photo, plate, car_model, car_color, category, photos, video, ai_result)
              VALUES (?,?,?,?,?,?,?,?,?,?)`)
    .run(req.user.uid, licenseNo, null, plate.toUpperCase(), ai.model, ai.color, cat.key, JSON.stringify(photos), video || null, JSON.stringify(ai));
  const u = q.userById.get(req.user.uid);
  res.json({ ok: true, ai, category: cat, token: tokenFor(u), message: 'submitted — admin verification required' });
}));

/* ---- AI vehicle check (plug-point for a real vision model) ---- */
function aiVehicleCheck(plate, photos, video) {
  const models = ['Toyota Vitz', 'Toyota Corolla', 'Toyota Prius', 'Suzuki Dzire', 'Suzuki Swift', 'Hyundai Accent', 'Lifan X50'];
  const colors = ['White', 'Silver', 'Grey', 'Black', 'Blue'];
  const plateMatch = photos.length >= 2;
  const conf = photos.length / 4 + (video ? 0.2 : 0);
  const model = models[(plate.length + photos.length) % models.length];
  const color = colors[plate.length % colors.length];
  let status = 'fail';
  if (plateMatch) status = conf >= 0.75 ? 'pass' : 'review';
  return { model, color, confidence: Math.min(0.97, conf).toFixed(2), plateMatch, status };
}

api.post('/driver/subscribe', authMiddleware, role('driver'), wrap((req, res) => {
  const { months, method } = req.body || {};
  const plan = q.plan.get(months);
  if (!plan) return res.status(400).json({ error: 'plan must be 1, 3 or 6 months' });
  const d = q.driverProfile.get(req.user.uid);
  if (!d) return res.status(400).json({ error: 'driver profile missing' });
  const expires = new Date(Date.now() + months * 30 * 864e5).toISOString().slice(0, 19).replace('T', ' ');
  db.prepare(`INSERT INTO subscriptions (driver_id, months, amount_birr, method, expires_at) VALUES (?,?,?,?,?)`)
    .run(req.user.uid, months, plan.price_birr, ['telebirr', 'cbe', 'cash', 'bank'].includes(method) ? method : 'telebirr', expires);
  res.json({ ok: true, months, amount: plan.price_birr, expiresAt: expires });
}));

api.post('/driver/online', authMiddleware, role('driver'), wrap((req, res) => {
  const d = q.driverProfile.get(req.user.uid);
  if (!d || !d.verified) return res.status(403).json({ error: 'not verified yet' });
  const sub = db.prepare('SELECT * FROM subscriptions WHERE driver_id=? ORDER BY id DESC LIMIT 1').get(req.user.uid);
  if (!sub || new Date(sub.expires_at + 'Z') < new Date()) return res.status(403).json({ error: 'active subscription required' });
  const { lat, lng } = req.body || {};
  db.prepare('UPDATE drivers SET online=1, lat=?, lng=? WHERE user_id=?').run(lat ?? null, lng ?? null, req.user.uid);
  res.json({ ok: true, online: true });
}));

api.post('/driver/offline', authMiddleware, role('driver'), wrap((req, res) => {
  db.prepare('UPDATE drivers SET online=0 WHERE user_id=?').run(req.user.uid);
  res.json({ ok: true });
}));

api.get('/driver/won-ride', authMiddleware, role('driver'), wrap((req, res) => {
  const t = db.prepare(`SELECT * FROM trips WHERE driver_id=? AND status='active' ORDER BY id DESC`).get(req.user.uid);
  if (!t) return res.json({ trip: null });
  const r = db.prepare('SELECT * FROM ride_requests WHERE id=?').get(t.request_id);
  const cust = q.userById.get(t.customer_id);
  const opts = db.prepare('SELECT * FROM route_options WHERE request_id=? ORDER BY recommended DESC').all(r.id)
    .map(o => ({ label: o.label, km: o.km, minutes: o.minutes, congestion: o.congestion, recommended: o.recommended, polyline: JSON.parse(o.polyline) }));
  res.json({ trip: {
    ...t, pin: r.pin, category: r.category,
    from: { name: r.from_name, lat: r.from_lat, lng: r.from_lng },
    to: { name: r.to_name, lat: r.to_lat, lng: r.to_lng },
    customer: cust.name, routes: opts,
  } });
}));

api.post('/driver/complete-trip', authMiddleware, role('driver'), wrap((req, res) => {
  const t = db.prepare(`SELECT * FROM trips WHERE driver_id=? AND status='active' ORDER BY id DESC`).get(req.user.uid);
  if (!t) return res.status(400).json({ error: 'no active trip' });
  db.prepare(`UPDATE trips SET status='completed', completed_at=datetime('now') WHERE id=?`).run(t.id);
  db.prepare('UPDATE users SET trips_done=trips_done+1 WHERE id IN (?,?)').run(t.driver_id, t.customer_id);
  events.emit('trip:completed', t.id, t.customer_id);
  res.json({ ok: true });
}));

/* live driver position → customers tracking the trip + drivers' marker */
api.post('/driver/location', authMiddleware, role('driver'), wrap((req, res) => {
  const { lat, lng } = req.body || {};
  if (!isFinite(+lat) || !isFinite(+lng)) return res.status(400).json({ error: 'lat/lng required' });
  db.prepare('UPDATE drivers SET lat=?, lng=? WHERE user_id=?').run(+lat, +lng, req.user.uid);
  const t = db.prepare(`SELECT * FROM trips WHERE driver_id=? AND status='active' ORDER BY id DESC`).get(req.user.uid);
  if (t) {
    db.prepare("UPDATE trips SET driver_lat=?, driver_lng=?, updated_at=datetime('now') WHERE id=?").run(+lat, +lng, t.id);
    events.emit('driver:location', t.customer_id, { lat: +lat, lng: +lng, tripId: t.id });
  }
  res.json({ ok: true });
}));

/* ============ rides & bids ============ */
/* The customer NEVER offers a fare. They pick a car category; the system's
   dynamic estimate is the anchor, and drivers bid their price around it. */
api.post('/rides', authMiddleware, role('customer'), wrap(async (req, res) => {
  const { from, to, category, paymentMethod } = req.body || {};
  const f = { lat: +from?.lat, lng: +from?.lng, name: from?.name };
  const t = { lat: +to?.lat, lng: +to?.lng, name: to?.name };
  if (!isFinite(f.lat) || !isFinite(f.lng) || !isFinite(t.lat) || !isFinite(t.lng))
    return res.status(400).json({ error: 'from/to must be {lat,lng,name}' });
  const cat = q.category.get(String(category || ''));
  if (!cat || !cat.active) return res.status(400).json({ error: 'pick a car category (GET /api/categories)' });
  const method = ['cash', 'telebirr', 'cbe'].includes(paymentMethod) ? paymentMethod : 'cash';
  const active = db.prepare(`SELECT id FROM trips WHERE customer_id=? AND status='active'`).get(req.user.uid);
  if (active) return res.status(400).json({ error: 'finish your active ride first' });
  let options;
  try { options = await routeOptions(f.lat, f.lng, t.lat, t.lng); }
  catch { options = [{ label: 'direct route', km: +kmBetween(f, t).toFixed(2), minutes: Math.round(kmBetween(f, t) / 22 * 60), congestion: 0, polyline: [[f.lat, f.lng], [t.lat, t.lng]], recommended: 1 }]; }
  const best = options.find(o => o.recommended) || options[0];
  const pin = String(crypto.randomInt(1000, 10000));
  /* dynamic fare for the chosen category — drivers bid around this anchor */
  const { estimate, breakdown } = computeFare({
    catKey: cat.key, km: best.km, minutes: best.minutes,
    congestion: best.congestion, lat: f.lat, lng: f.lng,
  });
  /* stamp the current geofence radius on the request: only drivers within
     this radius of the pick-up AND of the request's category see it */
  const radius = geoKm();
  const onlineDrivers = db.prepare(`SELECT d.lat, d.lng, d.category FROM drivers d
     WHERE d.verified=1 AND d.online=1 AND d.lat IS NOT NULL AND d.lng IS NOT NULL`).all();
  const noDrivers = !onlineDrivers.some(dp => dp.category === cat.key && kmBetween({ lat: dp.lat, lng: dp.lng }, f) <= radius);
  db.prepare(`INSERT INTO ride_requests (customer_id, category, from_name, from_lat, from_lng, to_name, to_lat, to_lng, km, estimate, offer, payment_method, pin, geofence_km, no_drivers)
              VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(req.user.uid, cat.key, f.name || 'Pick-up', f.lat, f.lng, t.name || 'Drop-off', t.lat, t.lng, best.km, estimate, estimate, method, pin, radius, noDrivers ? 1 : 0);
  const reqId = db.prepare('SELECT last_insert_rowid() i').get().i;
  const insOpt = db.prepare(`INSERT INTO route_options (request_id, label, km, minutes, congestion, polyline, recommended) VALUES (?,?,?,?,?,?,?)`);
  for (const o of options) insOpt.run(reqId, o.label, o.km, o.minutes, o.congestion, JSON.stringify(o.polyline), o.recommended ? 1 : 0);
  events.emit('request:new', reqId);
  res.json({ requestId: reqId, estimate, breakdown, km: best.km, minutes: best.minutes, pin, options, radius, noDrivers });
}));

api.get('/rides/active', authMiddleware, role('customer'), wrap((req, res) => {
  const r = db.prepare(`SELECT * FROM ride_requests WHERE customer_id=? AND status='searching' ORDER BY id DESC`).get(req.user.uid);
  if (!r) {
    const t = db.prepare(`SELECT * FROM trips WHERE customer_id=? AND status='active' ORDER BY id DESC`).get(req.user.uid);
    if (t) {
      const rr = db.prepare('SELECT * FROM ride_requests WHERE id=?').get(t.request_id);
      const drv = q.userById.get(t.driver_id), d = q.driverProfile.get(t.driver_id);
      return res.json({ request: null, trip: {
        ...t,
        from: { name: rr.from_name, lat: rr.from_lat, lng: rr.from_lng },
        to: { name: rr.to_name, lat: rr.to_lat, lng: rr.to_lng },
        pin: rr.pin,
        driver: { name: drv.name, rating: drv.rating, plate: d.plate, car: d.car_model, color: d.car_color, lat: t.driver_lat, lng: t.driver_lng },
      } });
    }
    return res.json({ request: null, trip: null });
  }
  const bids = db.prepare(`
    SELECT b.id, b.amount, b.created_at, u.id driverId, u.name, u.rating, u.trips_done,
           d.plate, d.car_model, d.car_color, d.lat drvLat, d.lng drvLng
    FROM bids b JOIN users u ON u.id=b.driver_id LEFT JOIN drivers d ON d.user_id=b.driver_id
    WHERE b.request_id=? ORDER BY b.amount ASC`).all(r.id);
  const dists = {};
  for (const b of bids) if (b.drvLat != null) {
    b.driverKmAway = +kmBetween({ lat: b.drvLat, lng: b.drvLng }, { lat: r.from_lat, lng: r.from_lng }).toFixed(1);
  }
  res.json({ request: {
    ...r, geofence_km: r.geofence_km ?? geoKm(),
    categoryInfo: r.category ? q.category.get(r.category) : null,
    from: { name: r.from_name, lat: r.from_lat, lng: r.from_lng },
    to: { name: r.to_name, lat: r.to_lat, lng: r.to_lng },
  }, bids });
}));

api.post('/bids', authMiddleware, role('driver'), wrap((req, res) => {
  const { requestId, amount } = req.body || {};
  const amountN = Math.round(Number(amount));
  const r = db.prepare("SELECT * FROM ride_requests WHERE id=? AND status='searching'").get(requestId);
  if (!r) return res.status(400).json({ error: 'request not open' });
  const d = q.driverProfile.get(req.user.uid);
  if (!d?.verified) return res.status(403).json({ error: 'not verified' });
  if (!d.online) return res.status(403).json({ error: 'go online first' });
  if (!d.category) return res.status(403).json({ error: 'your car category is not set — contact support' });
  /* category gate: a Comfort driver cannot bid on a Feres request */
  if (r.category && r.category !== d.category)
    return res.status(403).json({ error: `this request is for ${q.category.get(r.category)?.name || r.category} cars — yours is ${q.category.get(d.category)?.name || d.category}` });
  /* the system estimate is the anchor: bids land within ±35% of it,
     so the auction stays a market around a fair reference price */
  const anchor = r.estimate;
  if (!(amountN >= 50)) return res.status(400).json({ error: 'bid must be at least 50 ETB' });
  if (amountN < Math.round(anchor * 0.65) || amountN > Math.round(anchor * 1.35))
    return res.status(400).json({ error: `bid ${amountN} ETB is outside the fair window (±35%) around the system estimate of ${anchor} ETB` });
  /* geofence gate: driver must be inside the request's service radius */
  if (d.lat == null || d.lng == null)
    return res.status(403).json({ error: 'set your GPS position before bidding' });
  const dist = kmBetween({ lat: d.lat, lng: d.lng }, { lat: r.from_lat, lng: r.from_lng });
  const radius = Number(r.geofence_km) || geoKm();
  if (dist > radius)
    return res.status(403).json({ error: `out of range: ${dist.toFixed(1)} km away, service area is ${radius} km` });
  const existing = db.prepare('SELECT id FROM bids WHERE request_id=? AND driver_id=?').get(requestId, req.user.uid);
  if (existing) {
    db.prepare('UPDATE bids SET amount=? WHERE id=?').run(amountN, existing.id);
  } else {
    db.prepare('INSERT INTO bids (request_id, driver_id, amount) VALUES (?,?,?)').run(requestId, req.user.uid, amountN);
  }
  events.emit('bid:new', requestId);
  res.json({ ok: true, amount: amountN });
}));

/* open requests for online drivers, with distance from the driver.
   A driver only ever sees requests for THEIR OWN car category. */
api.get('/driver/open-requests', authMiddleware, role('driver'), wrap((req, res) => {
  const d = q.driverProfile.get(req.user.uid);
  if (!d?.online) return res.json({ requests: [], online: false });
  const cat = q.category.get(d.category) || null;
  const rows = db.prepare(`
    SELECT r.id, r.category, r.offer, r.estimate, r.km, r.created_at, r.payment_method,
           r.from_name, r.from_lat, r.from_lng, r.to_name, r.to_lat, r.to_lng, r.geofence_km, r.no_drivers,
           u.name customerName, u.rating customerRating
    FROM ride_requests r
    JOIN users u ON u.id=r.customer_id
    WHERE r.status='searching' AND u.id != ? AND (r.category=? OR r.category IS NULL)
    ORDER BY r.id DESC LIMIT 20`).all(req.user.uid, d.category);
  for (const row of rows) {
    row.from = { name: row.from_name, lat: row.from_lat, lng: row.from_lng };
    row.to = { name: row.to_name, lat: row.to_lat, lng: row.to_lng };
    delete row.from_name; delete row.from_lat; delete row.from_lng; delete row.to_name; delete row.to_lat; delete row.to_lng;
    if (cat) row.categoryInfo = { key: cat.key, name: cat.name, icon: cat.icon };
    if (d.lat != null) {
      row.kmAway = +kmBetween({ lat: d.lat, lng: d.lng }, row.from).toFixed(1);
    } else row.kmAway = null;
    row.myBid = db.prepare('SELECT amount FROM bids WHERE request_id=? AND driver_id=?').get(row.id, req.user.uid)?.amount ?? null;
    const all = db.prepare('SELECT MIN(amount) m, COUNT(*) c FROM bids WHERE request_id=?').get(row.id);
    row.minBid = all.m; row.bidCount = all.c;
  }
  /* geofence: only requests whose pick-up is within the service radius of
     this driver reach the driver app — nobody 15 km away sees the offer */
  const radius = geoKm();
  const visible = d.lat == null ? [] : rows.filter(row => row.kmAway <= Math.max(radius, Number(row.geofence_km) || radius));
  res.json({ requests: visible, online: true, radius });
}));

api.post('/rides/accept', authMiddleware, role('customer'), wrap((req, res) => {
  const { bidId } = req.body || {};
  const b = db.prepare(`
    SELECT b.*, r.customer_id cid, r.status rstat, r.pin, r.payment_method
    FROM bids b JOIN ride_requests r ON r.id=b.request_id WHERE b.id=?`).get(bidId);
  if (!b) return res.status(400).json({ error: 'bid not found' });
  if (b.cid !== req.user.uid) return res.status(403).json({ error: 'not your request' });
  if (b.rstat !== 'searching') return res.status(400).json({ error: 'request already matched' });
  db.prepare(`INSERT INTO trips (request_id, driver_id, customer_id, fare, payment_method)
              VALUES (?,?,?,?,?)`).run(b.request_id, b.driver_id, req.user.uid, b.amount, b.payment_method);
  db.prepare(`UPDATE ride_requests SET status='matched', matched_at=datetime('now') WHERE id=?`).run(b.request_id);
  events.emit('request:matched', b.request_id);
  const drv = q.userById.get(b.driver_id), d = q.driverProfile.get(b.driver_id);
  res.json({ ok: true, fare: b.amount, pin: b.pin, driver: { id: drv.id, name: drv.name, rating: drv.rating, plate: d.plate, car: d.car_model, color: d.car_color } });
}));

api.post('/rides/cancel', authMiddleware, role('customer'), wrap((req, res) => {
  const r = db.prepare("SELECT * FROM ride_requests WHERE customer_id=? AND status='searching' ORDER BY id DESC").get(req.user.uid);
  if (!r) return res.status(400).json({ error: 'no open request' });
  db.prepare("UPDATE ride_requests SET status='cancelled' WHERE id=?").run(r.id);
  events.emit('request:cancelled', r.id);
  res.json({ ok: true });
}));

api.post('/trips/rate', authMiddleware, wrap((req, res) => {
  const { tripId, stars, by } = req.body || {};
  const t = db.prepare('SELECT * FROM trips WHERE id=?').get(tripId);
  if (!t) return res.status(400).json({ error: 'trip not found' });
  if (t.status !== 'completed') return res.status(400).json({ error: 'trip not completed' });
  const s = Math.min(5, Math.max(1, Number(stars)));
  if (by === 'customer' && t.customer_id === req.user.uid) {
    if (t.rating_by_customer) return res.status(400).json({ error: 'already rated' });
    db.prepare('UPDATE trips SET rating_by_customer=? WHERE id=?').run(s, tripId);
    recomputeRating(t.driver_id);
  } else if (by === 'driver' && t.driver_id === req.user.uid) {
    if (t.rating_by_driver) return res.status(400).json({ error: 'already rated' });
    db.prepare('UPDATE trips SET rating_by_driver=? WHERE id=?').run(s, tripId);
    recomputeRating(t.customer_id);
  } else return res.status(403).json({ error: 'not your trip' });
  res.json({ ok: true });
}));

function recomputeRating(userId) {
  const got = db.prepare(`SELECT AVG(x) a FROM (
      SELECT rating_by_customer x FROM trips WHERE driver_id=?
      UNION ALL SELECT rating_by_driver x FROM trips WHERE customer_id=?)`).get(userId, userId);
  if (got.a != null) db.prepare('UPDATE users SET rating=? WHERE id=?').run(+got.a.toFixed(2), userId);
}

/* ============ support tickets ============ */
api.post('/tickets', authMiddleware, wrap((req, res) => {
  const { subject, body } = req.body || {};
  if (!subject || !body) return res.status(400).json({ error: 'subject and body required' });
  db.prepare('INSERT INTO tickets (user_id, subject, body) VALUES (?,?,?)').run(req.user.uid, subject, body);
  res.json({ ok: true });
}));

api.get('/tickets/mine', authMiddleware, wrap((req, res) => {
  const rows = db.prepare('SELECT * FROM tickets WHERE user_id=? ORDER BY id DESC').all(req.user.uid);
  res.json({ tickets: rows });
}));

/* ============ plans (public) ============ */
api.get('/plans', (req, res) => res.json({ plans: q.plans.all() }));

/* public platform settings — apps read the live geofence radius here */
api.get('/settings', (req, res) => res.json({
  geofenceKm: geoKm(),
  currency: q.setting.get('currency')?.value || 'ETB',
}));
