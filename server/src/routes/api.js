import { Router } from 'express';
import { q, db } from '../db.js';
import { sendSMS, issueOtp, checkOtp, tokenFor, authMiddleware, role } from '../auth.js';

export const api = Router();

const wrap = fn => (req, res) => { try { fn(req, res); } catch (e) { console.error(e); res.status(500).json({ error: 'server error' }); } };

/* ============ helpers ============ */
const fare = km => {
  const base = +q.setting.get('estimate_base').value, per = +q.setting.get('estimate_per_km').value;
  return Math.round((base + per * km) / 10) * 10;
};
const kmBetween = (a, b) => {
  const dy = (a.lat - b.lat) * 111.0, dx = (a.lng - b.lng) * 109.6;
  return Math.sqrt(dy * dy + dx * dx) * 1.35;
};
const pubUser = u => ({ id: u.id, phone: u.phone, name: u.name, role: u.role, rating: u.rating, trips: u.trips_done, fayda: !!u.fayda });

/* ============ locations ============ */
api.get('/locations', (req, res) => res.json(q.locs.all()));

api.post('/estimate', wrap((req, res) => {
  const { fromId, toId } = req.body || {};
  const f = q.locById.get(fromId), t = q.locById.get(toId);
  if (!f || !t) return res.status(400).json({ error: 'unknown locations' });
  if (f.id === t.id) return res.status(400).json({ error: 'same pick-up and drop-off' });
  const km = kmBetween(f, t);
  res.json({ km: +km.toFixed(2), estimate: fare(km), minutes: Math.max(4, Math.round(km / 22 * 60)) });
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
  const { name, fayda, licenseNo, plate, photos, video } = req.body || {};
  const f = String(fayda || '').replace(/\D/g, '');
  if (!name) return res.status(400).json({ error: 'name required' });
  if (f.length !== 12) return res.status(400).json({ error: 'Fayda is mandatory for drivers (12 digits)' });
  if (!licenseNo) return res.status(400).json({ error: 'license number required' });
  if (!plate) return res.status(400).json({ error: 'plate required' });
  if (!Array.isArray(photos) || photos.length < 2) return res.status(400).json({ error: 'at least 2 car photos required' });

  const ai = aiVehicleCheck(plate, photos, video);
  if (ai.status === 'fail') return res.status(400).json({ error: 'AI check failed: plate not detected on the car. Re-shoot photos.', ai });

  db.prepare("UPDATE users SET name=?, fayda=?, role='driver' WHERE id=?").run(name, f, req.user.uid);
  db.prepare(`INSERT INTO drivers (user_id, license_no, license_photo, plate, car_model, car_color, photos, video, ai_result)
              VALUES (?,?,?,?,?,?,?,?,?)`)
    .run(req.user.uid, licenseNo, null, plate.toUpperCase(), ai.model, ai.color, JSON.stringify(photos), video || null, JSON.stringify(ai));
  const u = q.userById.get(req.user.uid);
  res.json({ ok: true, ai, token: tokenFor(u), message: 'submitted — admin verification required' });
}));

/* ---- AI vehicle check (plug-point for a real vision model) ---- */
function aiVehicleCheck(plate, photos, video) {
  const models = ['Toyota Vitz', 'Toyota Corolla', 'Toyota Prius', 'Suzuki Dzire', 'Suzuki Swift', 'Hyundai Accent', 'Lifan X50'];
  const colors = ['White', 'Silver', 'Grey', 'Black', 'Blue'];
  const plateMatch = photos.length >= 2;      // >=2 good photos = plate readable (simulated signal)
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
  const from = q.locById.get(r.from_loc), to = q.locById.get(r.to_loc);
  res.json({ trip: { ...t, pin: r.pin, from: from.name, to: to.name, customer: cust.name } });
}));

api.post('/driver/complete-trip', authMiddleware, role('driver'), wrap((req, res) => {
  const t = db.prepare(`SELECT * FROM trips WHERE driver_id=? AND status='active' ORDER BY id DESC`).get(req.user.uid);
  if (!t) return res.status(400).json({ error: 'no active trip' });
  db.prepare(`UPDATE trips SET status='completed', completed_at=datetime('now') WHERE id=?`).run(t.id);
  db.prepare('UPDATE users SET trips_done=trips_done+1 WHERE id IN (?,?)').run(t.driver_id, t.customer_id);
  res.json({ ok: true });
}));

/* ============ rides & bids ============ */
api.post('/rides', authMiddleware, role('customer'), wrap((req, res) => {
  const { fromId, toId, offer, paymentMethod } = req.body || {};
  const f = q.locById.get(fromId), t = q.locById.get(toId);
  if (!f || !t || f.id === t.id) return res.status(400).json({ error: 'invalid route' });
  const offerN = Number(offer);
  if (!(offerN >= 50)) return res.status(400).json({ error: 'offer must be at least 50 ETB' });
  const method = ['cash', 'telebirr', 'cbe'].includes(paymentMethod) ? paymentMethod : 'cash';
  const active = db.prepare(`SELECT id FROM trips WHERE customer_id=? AND status='active'`).get(req.user.uid);
  if (active) return res.status(400).json({ error: 'finish your active ride first' });
  const km = kmBetween(f, t);
  const pin = String(crypto.randomInt(1000, 10000));
  db.prepare(`INSERT INTO ride_requests (customer_id, from_loc, to_loc, km, estimate, offer, payment_method, pin)
              VALUES (?,?,?,?,?,?,?,?)`)
    .run(req.user.uid, f.id, t.id, +km.toFixed(2), fare(km), offerN, method, pin);
  const reqId = db.prepare('SELECT last_insert_rowid() i').get().i;
  events.emit('request:new', reqId);
  res.json({ requestId: reqId, estimate: fare(km), km: +km.toFixed(2), pin });
}));

api.get('/rides/active', authMiddleware, role('customer'), wrap((req, res) => {
  const r = db.prepare(`SELECT * FROM ride_requests WHERE customer_id=? AND status='searching' ORDER BY id DESC`).get(req.user.uid);
  if (!r) {
    const t = db.prepare(`SELECT * FROM trips WHERE customer_id=? AND status IN ('active') ORDER BY id DESC`).get(req.user.uid);
    return res.json({ request: null, trip: t || null });
  }
  const bids = db.prepare(`
    SELECT b.id, b.amount, b.created_at, u.id driverId, u.name, u.rating, u.trips_done,
           d.plate, d.car_model, d.car_color, d.verified drvVerified
    FROM bids b JOIN users u ON u.id=b.driver_id LEFT JOIN drivers d ON d.user_id=b.driver_id
    WHERE b.request_id=? ORDER BY b.amount ASC`).all(r.id);
  res.json({ request: { ...r, from: q.locById.get(r.from_loc).name, to: q.locById.get(r.to_loc).name }, bids });
}));

api.post('/bids', authMiddleware, role('driver'), wrap((req, res) => {
  const { requestId, amount } = req.body || {};
  const amountN = Math.round(Number(amount));
  const r = db.prepare("SELECT * FROM ride_requests WHERE id=? AND status='searching'").get(requestId);
  if (!r) return res.status(400).json({ error: 'request not open' });
  const d = q.driverProfile.get(req.user.uid);
  if (!d?.verified) return res.status(403).json({ error: 'not verified' });
  if (!d.online) return res.status(403).json({ error: 'go online first' });
  if (!(amountN >= 50)) return res.status(400).json({ error: 'bid must be at least 50 ETB' });
  const existing = db.prepare('SELECT id FROM bids WHERE request_id=? AND driver_id=?').get(requestId, req.user.uid);
  if (existing) {
    db.prepare('UPDATE bids SET amount=? WHERE id=?').run(amountN, existing.id);
  } else {
    db.prepare('INSERT INTO bids (request_id, driver_id, amount) VALUES (?,?,?)').run(requestId, req.user.uid, amountN);
  }
  events.emit('bid:new', requestId);
  res.json({ ok: true, amount: amountN });
}));

/* open requests for online drivers */
api.get('/driver/open-requests', authMiddleware, role('driver'), wrap((req, res) => {
  const d = q.driverProfile.get(req.user.uid);
  if (!d?.online) return res.json({ requests: [], online: false });
  const rows = db.prepare(`
    SELECT r.id, r.offer, r.estimate, r.km, r.created_at, r.payment_method,
           fl.name fromName, tl.name toName, u.name customerName, u.rating customerRating
    FROM ride_requests r
    JOIN locations fl ON fl.id=r.from_loc JOIN locations tl ON tl.id=r.to_loc
    JOIN users u ON u.id=r.customer_id
    WHERE r.status='searching' AND u.id != ?
    ORDER BY r.id DESC LIMIT 20`).all(req.user.uid);
  for (const row of rows) {
    row.myBid = db.prepare('SELECT amount FROM bids WHERE request_id=? AND driver_id=?').get(row.id, req.user.uid)?.amount ?? null;
    const all = db.prepare('SELECT MIN(amount) m, COUNT(*) c FROM bids WHERE request_id=?').get(row.id);
    row.minBid = all.m; row.bidCount = all.c;
  }
  res.json({ requests: rows, online: true });
}));

api.post('/rides/accept', authMiddleware, role('customer'), wrap((req, res) => {
  const { bidId } = req.body || {};
  const b = db.prepare(`
    SELECT b.*, r.customer_id cid, r.status rstat, r.from_loc, r.to_loc, r.pin, r.payment_method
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
  const rows = db.prepare('SELECT rating_by_customer rc, rating_by_driver rd FROM trips WHERE driver_id=? OR customer_id=?').all(userId, userId);
  let sum = 0, n = 0;
  for (const r of rows) { const v = (userId ? r.rd : null); }
  // simple average of ratings received by this user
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

import crypto from 'node:crypto';
import { events } from '../events.js';
