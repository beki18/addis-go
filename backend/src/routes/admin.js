import { Router } from 'express';
import { db, q } from '../db.js';
import { authMiddleware, role, tokenFor } from '../auth.js';
import { events } from '../events.js';
import bcrypt from 'bcryptjs';

export const adminApi = Router();

const wrap = fn => (req, res) => { try { fn(req, res); } catch (e) { console.error(e); res.status(500).json({ error: 'server error' }); } };

/* admin login: phone + password */
adminApi.post('/login', wrap((req, res) => {
  const { phone, password } = req.body || {};
  const u = q.userByPhone.get(String(phone || ''));
  if (!u || u.role !== 'admin' || !u.password_hash) return res.status(401).json({ error: 'invalid credentials' });
  if (!bcrypt.compareSync(String(password || ''), u.password_hash)) return res.status(401).json({ error: 'invalid credentials' });
  res.json({ token: tokenFor(u), name: u.name });
}));

adminApi.use(authMiddleware, role('admin'));

/* overview KPIs */
adminApi.get('/overview', wrap((req, res) => {
  const one = s => db.prepare(s).get();
  res.json({
    customers: one(`SELECT COUNT(*) c FROM users WHERE role='customer'`).c,
    drivers: one(`SELECT COUNT(*) c FROM users WHERE role='driver'`).c,
    verifiedDrivers: one(`SELECT COUNT(*) c FROM drivers WHERE verified=1`).c,
    pendingDrivers: one(`SELECT COUNT(*) c FROM drivers WHERE verified=0 AND rejected=0`).c,
    requests: one(`SELECT COUNT(*) c FROM ride_requests`).c,
    trips: one(`SELECT COUNT(*) c FROM trips`).c,
    completedTrips: one(`SELECT COUNT(*) c FROM trips WHERE status='completed'`).c,
    revenue: one(`SELECT COALESCE(SUM(amount_birr),0) s FROM subscriptions`).s,
    openTickets: one(`SELECT COUNT(*) c FROM tickets WHERE status='open'`).c,
  });
}));

/* verification queue + all drivers */
adminApi.get('/drivers', wrap((req, res) => {
  const rows = db.prepare(`
    SELECT u.id, u.phone, u.name, u.fayda, u.rating,
           d.license_no, d.plate, d.car_model, d.car_color, d.ai_result, d.verified, d.rejected, d.online
    FROM users u JOIN drivers d ON d.user_id=u.id
    ORDER BY d.verified, d.rejected, u.id`).all();
  for (const r of rows) { try { r.ai_result = JSON.parse(r.ai_result || 'null'); } catch { r.ai_result = null; } }
  res.json({ drivers: rows });
}));

adminApi.post('/drivers/:id/approve', wrap((req, res) => {
  const d = db.prepare('SELECT user_id FROM drivers WHERE user_id=?').get(req.params.id);
  if (!d) return res.status(404).json({ error: 'driver not found' });
  db.prepare('UPDATE drivers SET verified=1, rejected=0 WHERE user_id=?').run(req.params.id);
  res.json({ ok: true });
}));

adminApi.post('/drivers/:id/reject', wrap((req, res) => {
  const d = db.prepare('SELECT user_id FROM drivers WHERE user_id=?').get(req.params.id);
  if (!d) return res.status(404).json({ error: 'driver not found' });
  db.prepare('UPDATE drivers SET rejected=1, verified=0, online=0 WHERE user_id=?').run(req.params.id);
  res.json({ ok: true });
}));

adminApi.get('/subscriptions', wrap((req, res) => {
  const rows = db.prepare(`
    SELECT s.*, u.name, u.phone FROM subscriptions s JOIN users u ON u.id=s.driver_id
    ORDER BY s.id DESC`).all();
  res.json({ subscriptions: rows });
}));

/* requests list is defined below with geofence candidates payload */

adminApi.get('/trips', wrap((req, res) => {
  const rows = db.prepare(`
    SELECT t.*, cu.name customerName, du.name driverName, d.plate,
           r.from_name fromName, r.to_name toName
    FROM trips t
    JOIN users cu ON cu.id=t.customer_id JOIN users du ON du.id=t.driver_id
    LEFT JOIN drivers d ON d.user_id=t.driver_id
    JOIN ride_requests r ON r.id=t.request_id
    ORDER BY t.id DESC LIMIT 100`).all();
  res.json({ trips: rows });
}));

/* support tickets */
adminApi.get('/tickets', wrap((req, res) => {
  const rows = db.prepare(`
    SELECT t.*, u.name, u.phone FROM tickets t JOIN users u ON u.id=t.user_id
    ORDER BY t.status='open' DESC, t.id DESC`).all();
  res.json({ tickets: rows });
}));

adminApi.post('/tickets/:id/reply', wrap((req, res) => {
  const { reply } = req.body || {};
  if (!reply) return res.status(400).json({ error: 'reply required' });
  const t = db.prepare('SELECT * FROM tickets WHERE id=?').get(req.params.id);
  if (!t) return res.status(404).json({ error: 'ticket not found' });
  db.prepare(`UPDATE tickets SET reply=?, status='resolved', replied_at=datetime('now') WHERE id=?`)
    .run(String(reply), t.id);
  res.json({ ok: true });
}));

/* plan prices + settings */
adminApi.get('/plans', wrap((req, res) => {
  res.json({ plans: q.plans.all(), settings: Object.fromEntries(db.prepare('SELECT key,value FROM settings').all().map(s => [s.key, s.value])) });
}));

adminApi.post('/plans', wrap((req, res) => {
  const { months, price } = req.body || {};
  if (![1, 3, 6].includes(+months)) return res.status(400).json({ error: 'months must be 1/3/6' });
  if (!(Number(price) >= 0)) return res.status(400).json({ error: 'price required' });
  db.prepare('UPDATE plans SET price_birr=? WHERE months=?').run(Number(price), +months);
  res.json({ ok: true });
}));

adminApi.post('/settings/estimate', wrap((req, res) => {
  const { base, perKm } = req.body || {};
  if (Number(base) > 0) q.setSetting.run('estimate_base', String(+base));
  if (Number(perKm) > 0) q.setSetting.run('estimate_per_km', String(+perKm));
  res.json({ ok: true });
}));

/* ============ geofence + dispatch (v4 features) ============ */

/* live geofence radius */
adminApi.get('/geofence', wrap((req, res) => {
  res.json({ geofenceKm: (() => { const v = Number(q.setting.get('geofence_km')?.value); return Number.isFinite(v) ? v : 5; })() });
}));

adminApi.post('/geofence', wrap((req, res) => {
  const v = Number(req.body?.geofenceKm);
  if (!(v >= 1 && v <= 20)) return res.status(400).json({ error: 'geofenceKm must be 1–20' });
  q.setSetting.run('geofence_km', String(v));
  res.json({ ok: true, geofenceKm: v });
}));

/* requests with driver-distance payload: every online driver's real
   haversine distance to the request pick-up, plus the in-range count */
const havKm = (a, b) => {
  const R = 6371;
  const dLat = (a.lat - b.lat) * Math.PI / 180, dLng = (a.lng - b.lng) * Math.PI / 180;
  const la1 = a.lat * Math.PI / 180, la2 = b.lat * Math.PI / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

adminApi.get('/requests', wrap((req, res) => {
  const rows = db.prepare(`
    SELECT r.*, u.name customerName, r.from_name fromName, r.to_name toName,
           (SELECT name FROM car_categories cc WHERE cc.key=r.category) categoryName,
           (SELECT COUNT(*) FROM bids b WHERE b.request_id=r.id) bidCount,
           (SELECT MIN(amount) FROM bids b WHERE b.request_id=r.id) minBid
    FROM ride_requests r
    JOIN users u ON u.id=r.customer_id
    ORDER BY r.id DESC LIMIT 100`).all();
  const online = db.prepare(`SELECT u.id, u.name, d.category, d.lat, d.lng FROM drivers d
     JOIN users u ON u.id=d.user_id WHERE d.verified=1 AND d.online=1`).all();
  for (const r of rows) {
    r.from = { name: r.from_name, lat: r.from_lat, lng: r.from_lng };
    r.to = { name: r.to_name, lat: r.to_lat, lng: r.to_lng };
    const radius = Number(r.geofence_km) || 5;
    /* candidates filtered to the request's category — a Feres request
       should not be dispatched to a Luxury driver */
    r.candidates = online.filter(d => !r.category || d.category === r.category).map(d => ({
      id: d.id, name: d.name,
      lat: d.lat, lng: d.lng,
      kmAway: (d.lat != null) ? +havKm({ lat: d.lat, lng: d.lng }, r.from).toFixed(1) : null,
    })).sort((a, b) => (a.kmAway ?? 1e9) - (b.kmAway ?? 1e9));
    r.inRangeCount = r.candidates.filter(c => c.kmAway != null && c.kmAway <= radius).length;
    r.noDrivers = !!r.no_drivers && r.status === 'searching' && r.inRangeCount === 0;
  }
  res.json({ requests: rows });
}));

/* manual dispatch: assign a specific driver to a searching request —
   used when nobody in range takes the customer's offer */
adminApi.post('/dispatch', wrap((req, res) => {
  const { requestId, driverId, fare } = req.body || {};
  const r = db.prepare(`SELECT * FROM ride_requests WHERE id=? AND status='searching'`).get(requestId);
  if (!r) return res.status(400).json({ error: 'request not found or not searching' });
  const drv = q.userById.get(driverId), d = q.driverProfile.get(driverId);
  if (!drv || !d?.verified) return res.status(400).json({ error: 'driver not found or not verified' });
  const amount = Math.round(Number(fare) || r.offer);
  db.prepare(`INSERT INTO trips (request_id, driver_id, customer_id, fare, payment_method, assigned_by_admin)
              VALUES (?,?,?,?,?,1)`)
    .run(r.id, driverId, r.customer_id, amount, r.payment_method);
  db.prepare(`UPDATE ride_requests SET status='matched', dispatched_by_admin=1, matched_at=datetime('now') WHERE id=?`).run(r.id);
  events.emit('request:matched', r.id);
  res.json({
    ok: true, fare: amount, pin: r.pin,
    driver: { id: drv.id, name: drv.name, rating: drv.rating, plate: d.plate, car: d.car_model, color: d.car_color, lat: d.lat, lng: d.lng },
    kmAway: (d.lat != null) ? +havKm({ lat: d.lat, lng: d.lng }, { lat: r.from_lat, lng: r.from_lng }).toFixed(1) : null,
  });
}));

/* trips list gains the admin-assigned flag */
adminApi.get('/trips', wrap((req, res) => {
  const rows = db.prepare(`
    SELECT t.*, cu.name customerName, du.name driverName, d.plate,
           r.from_name fromName, r.to_name toName
    FROM trips t
    JOIN users cu ON cu.id=t.customer_id JOIN users du ON du.id=t.driver_id
    LEFT JOIN drivers d ON d.user_id=t.driver_id
    JOIN ride_requests r ON r.id=t.request_id
    ORDER BY t.id DESC LIMIT 100`).all();
  res.json({ trips: rows });
}));

/* ============ car categories (CRUD) + dynamic fare settings ============ */

adminApi.get('/categories', wrap((req, res) => {
  res.json({ categories: db.prepare('SELECT * FROM car_categories ORDER BY sort').all() });
}));

adminApi.post('/categories', wrap((req, res) => {
  const { key, name, base, perKm, minFare, seats, icon, description, active, sort } = req.body || {};
  const k = String(key || '').trim().toLowerCase();
  if (!/^[a-z0-9_-]{2,20}$/.test(k)) return res.status(400).json({ error: 'key must be 2-20 chars a-z0-9_-' });
  if (!name) return res.status(400).json({ error: 'name required' });
  const b = Number(base), pk = Number(perKm), mf = Number(minFare);
  if (!(b >= 0 && pk > 0 && mf >= 0)) return res.status(400).json({ error: 'base/perKm/minFare must be valid numbers' });
  if (db.prepare('SELECT key FROM car_categories WHERE key=?').get(k))
    return res.status(400).json({ error: 'category key already exists' });
  db.prepare(`INSERT INTO car_categories (key, name, base, per_km, min_fare, seats, icon, description, active, sort)
              VALUES (?,?,?,?,?,?,?,?,?,?)`)
    .run(k, String(name), b, pk, mf, Math.max(1, +seats || 4), String(icon || '🚕').slice(0, 4),
         String(description || ''), active ? 1 : 0, Number(sort) || 99);
  res.json({ ok: true });
}));

adminApi.post('/categories/:key', wrap((req, res) => {
  const cat = db.prepare('SELECT key FROM car_categories WHERE key=?').get(req.params.key);
  if (!cat) return res.status(404).json({ error: 'category not found' });
  const { name, base, perKm, minFare, seats, icon, description, active, sort } = req.body || {};
  const sets = [], vals = [];
  if (name != null) { sets.push('name=?'); vals.push(String(name)); }
  if (base != null) { if (!(Number(base) >= 0)) return res.status(400).json({ error: 'bad base' }); sets.push('base=?'); vals.push(Number(base)); }
  if (perKm != null) { if (!(Number(perKm) > 0)) return res.status(400).json({ error: 'bad perKm' }); sets.push('per_km=?'); vals.push(Number(perKm)); }
  if (minFare != null) { if (!(Number(minFare) >= 0)) return res.status(400).json({ error: 'bad minFare' }); sets.push('min_fare=?'); vals.push(Number(minFare)); }
  if (seats != null) { sets.push('seats=?'); vals.push(Math.max(1, +seats || 4)); }
  if (icon != null) { sets.push('icon=?'); vals.push(String(icon).slice(0, 4)); }
  if (description != null) { sets.push('description=?'); vals.push(String(description)); }
  if (active != null) { sets.push('active=?'); vals.push(active ? 1 : 0); }
  if (sort != null) { sets.push('sort=?'); vals.push(Number(sort) || 99); }
  if (!sets.length) return res.status(400).json({ error: 'nothing to update' });
  vals.push(req.params.key);
  db.prepare(`UPDATE car_categories SET ${sets.join(',')} WHERE key=?`).run(...vals);
  res.json({ ok: true });
}));

/* dynamic fare engine settings (peak/night multipliers, congestion weight,
   demand cap) — these modulate every category's estimate */
adminApi.post('/fare-settings', wrap((req, res) => {
  const { peakMultiplier, nightMultiplier, congestionWeight, demandCap } = req.body || {};
  const set = (k, v, lo, hi) => {
    const n = Number(v);
    if (v == null || !Number.isFinite(n) || n < lo || n > hi) return false;
    q.setSetting.run(k, String(n));
    return true;
  };
  const okP = set('peak_multiplier', peakMultiplier, 1, 2);
  const okN = set('night_multiplier', nightMultiplier, 1, 2);
  const okC = set('congestion_weight', congestionWeight, 0, 1);
  const okD = set('demand_cap', demandCap, 1, 3);
  if (!(okP && okN && okC && okD)) return res.status(400).json({ error: 'peak/night 1–2, congestion 0–1, demandCap 1–3' });
  res.json({ ok: true });
}));
