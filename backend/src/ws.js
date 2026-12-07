import { WebSocketServer } from 'ws';
import jwt from 'jsonwebtoken';
import { db, q } from './db.js';
import { events } from './events.js';
import { JWT_SECRET } from './ws-config.js';

const JWT_S = process.env.JWT_SECRET || JWT_SECRET;

const clients = new Map(); // ws -> { uid, role }

export function initWs(server, path = '/ws') {
  const wss = new WebSocketServer({ server, path });

  wss.on('connection', (ws, req) => {
    // token from query ?token=...
    let uid = null, role = null;
    try {
      const url = new URL(req.url, 'http://x');
      const tok = url.searchParams.get('token');
      const payload = jwt.verify(tok, JWT_S);
      uid = payload.uid; role = payload.role;
    } catch { ws.close(1008, 'bad token'); return; }
    clients.set(ws, { uid, role });
    ws.send(JSON.stringify({ type: 'hello', uid, role }));

    ws.on('close', () => clients.delete(ws));
    ws.on('error', () => clients.delete(ws));
  });

  /* ---- fan-out events ---- */
  events.on('request:new', reqId => {
    broadcastToRole('driver', { type: 'request:new', requestId: reqId });
  });
  events.on('bid:new', reqId => {
    // to customer who owns the request
    const r = db.prepare('SELECT customer_id FROM ride_requests WHERE id=?').get(reqId);
    if (r) sendToUid(r.customer_id, { type: 'bid:new', requestId: reqId });
    // and to all drivers watching that request
    broadcastToRole('driver', { type: 'bid:new', requestId: reqId });
  });
  events.on('request:matched', reqId => {
    broadcast({ type: 'request:matched', requestId: reqId });
  });
  events.on('request:cancelled', reqId => {
    broadcast({ type: 'request:cancelled', requestId: reqId });
  });
  events.on('trip:completed', (tripId, customerId) => {
    sendToUid(customerId, { type: 'trip:completed', tripId });
    broadcast({ type: 'trip:completed', tripId });
  });
  /* live driver position → the customer tracking that trip */
  events.on('driver:location', (customerId, pos) => {
    sendToUid(customerId, { type: 'driver:location', ...pos });
  });

  function sendToUid(uid, msg) {
    for (const [ws, meta] of clients) if (meta.uid === uid) safeSend(ws, msg);
  }
  function broadcastToRole(role, msg) {
    for (const [ws, meta] of clients) if (meta.role === role) safeSend(ws, msg);
  }
  function broadcast(msg) {
    for (const [ws] of clients) safeSend(ws, msg);
  }
  function safeSend(ws, msg) {
    if (ws.readyState === ws.OPEN) { try { ws.send(JSON.stringify(msg)); } catch {} }
  }
}
