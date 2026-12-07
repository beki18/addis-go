import { WebSocketServer, type WebSocket } from 'ws';
import type { Server } from 'node:http';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.js';
import { rideRequests, users } from '../db/schema.js';
import { verifyAccessToken } from '../lib/tokens.js';
import { events } from '../lib/events.js';

interface ClientMeta {
  uid: number;
  role: 'customer' | 'driver' | 'admin';
  alive: boolean;
}

const clients = new Map<WebSocket, ClientMeta>();

export function initWs(server: Server, path = '/ws') {
  const wss = new WebSocketServer({ server, path });

  wss.on('connection', (ws, req) => {
    let uid: number;

    try {
      const url = new URL(req.url ?? '', 'http://localhost');
      const token = url.searchParams.get('token');
      if (!token) throw new Error('no token');
      const payload = verifyAccessToken(token);
      uid = payload.uid;
    } catch {
      ws.close(1008, 'Authentication failed');
      return;
    }

    /*
     * The role is read from the database rather than the token: a customer who
     * is approved as a driver keeps the same access token, and the socket must
     * see the new role straight away.
     */
    void db
      .select({ id: users.id, role: users.role, status: users.status })
      .from(users)
      .where(eq(users.id, uid))
      .limit(1)
      .then((rows) => {
        const user = rows[0];
        if (!user || user.status !== 'active') {
          ws.close(1008, 'Account not active');
          return;
        }

        const meta: ClientMeta = { uid: user.id, role: user.role, alive: true };
        clients.set(ws, meta);
        ws.send(JSON.stringify({ type: 'hello', uid: user.id, role: user.role }));

        ws.on('pong', () => {
          const current = clients.get(ws);
          if (current) current.alive = true;
        });
        ws.on('close', () => clients.delete(ws));
        ws.on('error', () => clients.delete(ws));
      })
      .catch(() => ws.close(1011, 'Could not verify the account'));
  });

  /* heartbeat: drop dead connections so counts stay accurate */
  const interval = setInterval(() => {
    for (const [ws, meta] of clients) {
      if (!meta.alive) {
        ws.terminate();
        clients.delete(ws);
        continue;
      }
      meta.alive = false;
      try {
        ws.ping();
      } catch {
        clients.delete(ws);
      }
    }
  }, 30_000);
  wss.on('close', () => clearInterval(interval));

  /* ---------------- fan-out ---------------- */

  events.on('request:new', (payload: { requestId: number; fromLocationId?: number; toLocationId?: number }) => {
    broadcastToRole('driver', { type: 'request:new', requestId: payload.requestId });
    broadcastToRole('admin', { type: 'request:new', requestId: payload.requestId });
  });

  events.on('bid:new', (payload: { requestId: number; customerId: number }) => {
    /* the customer who owns the request */
    sendToUid(payload.customerId, { type: 'bid:new', requestId: payload.requestId });
    /* the driver who placed it, for confirmation */
    broadcastToRole('driver', { type: 'bid:new', requestId: payload.requestId });
  });

  events.on('request:matched', (payload: { requestId: number; tripId: number; driverId: number; customerId: number }) => {
    sendToUid(payload.customerId, { type: 'request:matched', ...payload });
    sendToUid(payload.driverId, { type: 'request:matched', ...payload });
    /* the other drivers who bid, so they can stand down */
    broadcastToRole('driver', { type: 'request:matched', ...payload });
  });

  events.on('request:cancelled', (payload: { requestId: number }) => {
    broadcastToRole('driver', { type: 'request:cancelled', requestId: payload.requestId });
  });

  events.on('trip:completed', (payload: { tripId: number; customerId: number; driverId: number }) => {
    sendToUid(payload.customerId, { type: 'trip:completed', ...payload });
    sendToUid(payload.driverId, { type: 'trip:completed', ...payload });
  });

  events.on('sos', (payload: { tripId: number; customerId: number; driverId: number }) => {
    broadcastToRole('admin', { type: 'sos', ...payload });
    sendToUid(payload.customerId, { type: 'sos', ...payload });
  });

  events.on('dispute:new', (payload: { tripId: number }) => {
    broadcastToRole('admin', { type: 'dispute:new', ...payload });
  });

  events.on('ticket:new', (payload: { ticketId: number; userId: number }) => {
    broadcastToRole('admin', { type: 'ticket:new', ticketId: payload.ticketId });
    sendToUid(payload.userId, { type: 'ticket:new', ticketId: payload.ticketId });
  });

  events.on('payment:pending', (payload: { paymentId: number; driverId: number }) => {
    broadcastToRole('admin', { type: 'payment:pending', ...payload });
    sendToUid(payload.driverId, { type: 'payment:pending', ...payload });
  });

  /* ---------------- helpers ---------------- */

  function sendToUid(uid: number, message: unknown) {
    const payload = JSON.stringify(message);
    for (const [ws, meta] of clients) {
      if (meta.uid === uid) safeSend(ws, payload);
    }
  }

  function broadcastToRole(role: 'customer' | 'driver' | 'admin', message: unknown) {
    const payload = JSON.stringify(message);
    for (const [ws, meta] of clients) {
      if (meta.role === role) safeSend(ws, payload);
    }
  }

  function safeSend(ws: WebSocket, payload: string) {
    if (ws.readyState !== ws.OPEN) return;
    try {
      ws.send(payload);
    } catch {
      clients.delete(ws);
    }
  }
}

/** Cancel ride requests whose window has closed. Called on an interval. */
export async function expireStaleRequests() {
  const rows = await db
    .select({ id: rideRequests.id })
    .from(rideRequests)
    .where(eq(rideRequests.status, 'searching'));
  const now = Date.now();
  for (const row of rows) {
    const full = await db.query.rideRequests.findFirst({
      where: (t, { eq: e }) => e(t.id, row.id),
    });
    if (full && full.expiresAt.getTime() < now) {
      const { sql } = await import('drizzle-orm');
      await db
        .update(rideRequests)
        .set({ status: 'expired' })
        .where(sql`${rideRequests.id} = ${full.id}`);
      events.emit('request:cancelled', { requestId: full.id });
    }
  }
  void users;
}
