import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { api } from './routes/api.js';
import { adminApi } from './routes/admin.js';
import { initWs } from './ws.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.json({ limit: '2mb' }));

/* CORS: allow the mobile app / any client in dev */
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

app.get('/api/health', (req, res) => res.json({ ok: true, name: 'addis-go-server', time: new Date().toISOString() }));

app.use('/api', api);
app.use('/api/admin', adminApi);   // register AFTER api? no: admin routes own /api/admin/*

/* admin system: standalone web app (admin-system/index.html).
   The backend serves it at / in dev; deploy it on its own host in prod. */
const adminDist = path.join(__dirname, '..', '..', 'admin-system');
app.use(express.static(adminDist, { extensions: ['html'] }));

const PORT = process.env.PORT || 3000;
const server = app.listen(PORT, () => console.log(`Addis Go server on :${PORT} (API /api, WS /ws, admin panel /)`));
initWs(server, '/ws');

/* housekeeping: expire stale searching requests (customer killed the app,
   driver feed and admin monitor must not fill with zombies). Bids on an
   expired request are cleaned by the ON DELETE CASCADE-equivalent below. */
import { db } from './db.js';
import { events } from './events.js';
const REQUEST_TTL_MIN = +process.env.REQUEST_TTL_MIN || 30;
setInterval(() => {
  try {
    const stale = db.prepare(
      `SELECT id FROM ride_requests WHERE status='searching' AND created_at < datetime('now', '-' || ? || ' minutes')`
    ).all(REQUEST_TTL_MIN);
    for (const r of stale) {
      db.prepare(`UPDATE ride_requests SET status='cancelled' WHERE id=?`).run(r.id);
      events.emit('request:cancelled', r.id);
    }
    if (stale.length) console.log(`[sweep] expired ${stale.length} stale request(s) after ${REQUEST_TTL_MIN} min`);
  } catch (e) { console.error('[sweep]', e.message); }
}, 60_000).unref();

/* store io for tests */
export { app, server };
