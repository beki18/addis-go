import { Router } from 'express';
import { db, q } from '../db.js';
import { authMiddleware, role, tokenFor } from '../auth.js';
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

adminApi.get('/requests', wrap((req, res) => {
  const rows = db.prepare(`
    SELECT r.*, u.name customerName, fl.name fromName, tl.name toName,
           (SELECT COUNT(*) FROM bids b WHERE b.request_id=r.id) bidCount,
           (SELECT MIN(amount) FROM bids b WHERE b.request_id=r.id) minBid
    FROM ride_requests r
    JOIN users u ON u.id=r.customer_id
    JOIN locations fl ON fl.id=r.from_loc JOIN locations tl ON tl.id=r.to_loc
    ORDER BY r.id DESC LIMIT 100`).all();
  res.json({ requests: rows });
}));

adminApi.get('/trips', wrap((req, res) => {
  const rows = db.prepare(`
    SELECT t.*, cu.name customerName, du.name driverName, d.plate,
           fl.name fromName, tl.name toName
    FROM trips t
    JOIN users cu ON cu.id=t.customer_id JOIN users du ON du.id=t.driver_id
    LEFT JOIN drivers d ON d.user_id=t.driver_id
    JOIN ride_requests r ON r.id=t.request_id
    JOIN locations fl ON fl.id=r.from_loc JOIN locations tl ON tl.id=r.to_loc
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
