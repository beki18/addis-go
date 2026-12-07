import { Router } from 'express';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.js';
import {
  bids,
  driverProfiles,
  locations,
  rideRequests,
  trips,
  users,
} from '../db/schema.js';
import { requireAuth, requireRole, type AuthedRequest } from '../lib/auth.js';
import { randomDigits } from '../lib/crypto.js';
import { events } from '../lib/events.js';
import { fareFor, kmBetween, minutesFor } from '../services/fare.js';

export const ridesRouter = Router();

ridesRouter.get('/locations', async (_req, res) => {
  const rows = await db
    .select({ id: locations.id, name: locations.name, lat: locations.lat, lng: locations.lng })
    .from(locations)
    .where(eq(locations.active, true))
    .orderBy(locations.name);
  res.json({ locations: rows });
});

const estimateSchema = z.object({
  fromId: z.number().int().positive(),
  toId: z.number().int().positive(),
});

ridesRouter.post('/estimate', async (req, res) => {
  const parsed = estimateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Choose a pick-up and drop-off.' });

  const rows = await db
    .select()
    .from(locations)
    .where(inArray(locations.id, [parsed.data.fromId, parsed.data.toId]));
  const from = rows.find((l) => l.id === parsed.data.fromId);
  const to = rows.find((l) => l.id === parsed.data.toId);
  if (!from || !to) return res.status(400).json({ error: 'Unknown location.' });
  if (from.id === to.id) return res.status(400).json({ error: 'Pick-up and drop-off must differ.' });

  const km = kmBetween(from.lat, from.lng, to.lat, to.lng);
  const estimate = fareFor(km);
  res.json({
    km: Number(km.toFixed(2)),
    estimate,
    minutes: minutesFor(km),
    currency: 'ETB',
  });
});

const createRideSchema = z.object({
  fromId: z.number().int().positive(),
  toId: z.number().int().positive(),
  offer: z.number().int().min(50, 'Your offer must be at least 50 ETB.'),
  paymentMethod: z.enum(['cash', 'telebirr', 'cbe_birr']).default('cash'),
});

ridesRouter.post('/rides', requireAuth, requireRole('customer'), async (req: AuthedRequest, res) => {
  const parsed = createRideSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Check your request.' });
  }

  const rows = await db
    .select()
    .from(locations)
    .where(inArray(locations.id, [parsed.data.fromId, parsed.data.toId]));
  const from = rows.find((l) => l.id === parsed.data.fromId);
  const to = rows.find((l) => l.id === parsed.data.toId);
  if (!from || !to || from.id === to.id) {
    return res.status(400).json({ error: 'Choose two different places.' });
  }

  const active = await db
    .select({ id: trips.id })
    .from(trips)
    .where(and(eq(trips.customerId, req.user!.id), eq(trips.status, 'active')))
    .limit(1);
  if (active.length) {
    return res.status(400).json({ error: 'Finish your current ride before booking another.' });
  }

  const searching = await db
    .select({ id: rideRequests.id })
    .from(rideRequests)
    .where(and(eq(rideRequests.customerId, req.user!.id), eq(rideRequests.status, 'searching')))
    .limit(1);
  if (searching.length) {
    return res.status(400).json({ error: 'You already have an open request.' });
  }

  const km = kmBetween(from.lat, from.lng, to.lat, to.lng);
  const estimate = fareFor(km);
  const pin = randomDigits(4);

  const inserted = await db
    .insert(rideRequests)
    .values({
      customerId: req.user!.id,
      fromLocationId: from.id,
      toLocationId: to.id,
      distanceKm: Number(km.toFixed(2)),
      estimateBirr: estimate,
      offerBirr: parsed.data.offer,
      paymentMethod: parsed.data.paymentMethod,
      pickupPin: pin,
      expiresAt: new Date(Date.now() + 10 * 60_000),
    })
    .returning();

  const request = inserted[0]!;
  events.emit('request:new', { requestId: request.id, fromLocationId: from.id, toLocationId: to.id });

  res.json({
    requestId: request.id,
    estimate,
    km: Number(km.toFixed(2)),
    minutes: minutesFor(km),
    pickupPin: pin,
    expiresAt: request.expiresAt,
  });
});

/** The customer's open request with its bids, or the active trip. */
ridesRouter.get('/rides/active', requireAuth, requireRole('customer'), async (req: AuthedRequest, res) => {
  const searching = await db
    .select()
    .from(rideRequests)
    .where(and(eq(rideRequests.customerId, req.user!.id), eq(rideRequests.status, 'searching')))
    .orderBy(desc(rideRequests.id))
    .limit(1);
  const request = searching[0];

  if (!request) {
    const active = await db
      .select()
      .from(trips)
      .where(and(eq(trips.customerId, req.user!.id), eq(trips.status, 'active')))
      .orderBy(desc(trips.id))
      .limit(1);
    return res.json({ request: null, trip: active[0] ?? null, bids: [] });
  }

  const locRows = await db
    .select()
    .from(locations)
    .where(inArray(locations.id, [request.fromLocationId, request.toLocationId]));
  const from = locRows.find((l) => l.id === request.fromLocationId);
  const to = locRows.find((l) => l.id === request.toLocationId);

  const bidRows = await db
    .select({
      id: bids.id,
      amountBirr: bids.amountBirr,
      createdAt: bids.createdAt,
      driverId: users.id,
      driverName: users.name,
      rating: users.rating,
      tripsDone: users.tripsDone,
      plate: driverProfiles.plate,
      carMake: driverProfiles.carMake,
      carModel: driverProfiles.carModel,
      carColor: driverProfiles.carColor,
      lat: driverProfiles.lat,
      lng: driverProfiles.lng,
    })
    .from(bids)
    .innerJoin(users, eq(users.id, bids.driverId))
    .leftJoin(driverProfiles, eq(driverProfiles.userId, bids.driverId))
    .where(eq(bids.requestId, request.id))
    .orderBy(bids.amountBirr);

  res.json({
    request: {
      id: request.id,
      offerBirr: request.offerBirr,
      estimateBirr: request.estimateBirr,
      distanceKm: request.distanceKm,
      pickupPin: request.pickupPin,
      paymentMethod: request.paymentMethod,
      createdAt: request.createdAt,
      expiresAt: request.expiresAt,
      from: from?.name,
      to: to?.name,
      fromLat: from?.lat,
      fromLng: from?.lng,
      toLat: to?.lat,
      toLng: to?.lng,
    },
    bids: bidRows.map((b) => ({
      id: b.id,
      amountBirr: b.amountBirr,
      createdAt: b.createdAt,
      driver: {
        id: b.driverId,
        name: b.driverName,
        rating: Number(b.rating),
        tripsDone: b.tripsDone,
        plate: b.plate,
        car: [b.carMake, b.carModel].filter(Boolean).join(' '),
        color: b.carColor,
        lat: b.lat,
        lng: b.lng,
      },
    })),
  });
});

const bidSchema = z.object({
  requestId: z.number().int().positive(),
  amount: z.number().int().min(50, 'Your bid must be at least 50 ETB.'),
});

ridesRouter.post('/bids', requireAuth, requireRole('driver'), async (req: AuthedRequest, res) => {
  const parsed = bidSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Check your bid.' });
  }

  const requestRows = await db
    .select()
    .from(rideRequests)
    .where(eq(rideRequests.id, parsed.data.requestId))
    .limit(1);
  const request = requestRows[0];
  if (!request || request.status !== 'searching') {
    return res.status(400).json({ error: 'That request is no longer open.' });
  }

  const profileRows = await db
    .select()
    .from(driverProfiles)
    .where(eq(driverProfiles.userId, req.user!.id))
    .limit(1);
  const profile = profileRows[0];
  if (!profile) return res.status(403).json({ error: 'Complete your driver registration.' });
  if (profile.verification !== 'approved' && profile.verification !== 'auto_pass') {
    return res.status(403).json({ error: 'Your documents are still being verified.' });
  }
  if (!profile.online) return res.status(403).json({ error: 'Go online to bid.' });

  const existing = await db
    .select({ id: bids.id })
    .from(bids)
    .where(and(eq(bids.requestId, request.id), eq(bids.driverId, req.user!.id)))
    .limit(1);

  if (existing.length) {
    await db
      .update(bids)
      .set({ amountBirr: parsed.data.amount, updatedAt: new Date() })
      .where(eq(bids.id, existing[0]!.id));
  } else {
    await db.insert(bids).values({
      requestId: request.id,
      driverId: req.user!.id,
      amountBirr: parsed.data.amount,
    });
  }

  events.emit('bid:new', { requestId: request.id, customerId: request.customerId });
  res.json({ ok: true, amountBirr: parsed.data.amount });
});

const acceptSchema = z.object({ bidId: z.number().int().positive() });

ridesRouter.post('/rides/accept', requireAuth, requireRole('customer'), async (req: AuthedRequest, res) => {
  const parsed = acceptSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Choose a bid to accept.' });

  const rows = await db
    .select({ bid: bids, request: rideRequests })
    .from(bids)
    .innerJoin(rideRequests, eq(rideRequests.id, bids.requestId))
    .where(eq(bids.id, parsed.data.bidId))
    .limit(1);

  const row = rows[0];
  if (!row) return res.status(400).json({ error: 'That bid is no longer available.' });
  if (row.request.customerId !== req.user!.id) {
    return res.status(403).json({ error: 'That bid belongs to another request.' });
  }
  if (row.request.status !== 'searching') {
    return res.status(400).json({ error: 'This request was already matched.' });
  }

  const inserted = await db
    .insert(trips)
    .values({
      requestId: row.request.id,
      driverId: row.bid.driverId,
      customerId: req.user!.id,
      fareBirr: row.bid.amountBirr,
      paymentMethod: row.request.paymentMethod,
      pickupPin: row.request.pickupPin,
      status: 'active',
    })
    .returning();
  const trip = inserted[0]!;

  await db
    .update(rideRequests)
    .set({ status: 'matched', matchedAt: new Date() })
    .where(eq(rideRequests.id, row.request.id));

  events.emit('request:matched', {
    requestId: row.request.id,
    tripId: trip.id,
    driverId: trip.driverId,
    customerId: trip.customerId,
  });

  const driver = (
    await db.select().from(users).where(eq(users.id, trip.driverId)).limit(1)
  )[0];
  const driverProfile = (
    await db.select().from(driverProfiles).where(eq(driverProfiles.userId, trip.driverId)).limit(1)
  )[0];

  res.json({
    ok: true,
    trip,
    pickupPin: trip.pickupPin,
    fareBirr: trip.fareBirr,
    driver: {
      id: driver?.id,
      name: driver?.name,
      rating: driver?.rating,
      phone: driver?.phone,
      plate: driverProfile?.plate,
      car: [driverProfile?.carMake, driverProfile?.carModel].filter(Boolean).join(' '),
      color: driverProfile?.carColor,
      lat: driverProfile?.lat,
      lng: driverProfile?.lng,
    },
  });
});

ridesRouter.post('/rides/cancel', requireAuth, requireRole('customer'), async (req: AuthedRequest, res) => {
  const rows = await db
    .select()
    .from(rideRequests)
    .where(and(eq(rideRequests.customerId, req.user!.id), eq(rideRequests.status, 'searching')))
    .orderBy(desc(rideRequests.id))
    .limit(1);
  if (!rows.length) return res.status(400).json({ error: 'You have no open request.' });

  await db
    .update(rideRequests)
    .set({ status: 'cancelled' })
    .where(eq(rideRequests.id, rows[0]!.id));

  events.emit('request:cancelled', { requestId: rows[0]!.id });
  res.json({ ok: true });
});

/** The active trip for the signed-in customer. */
ridesRouter.get('/trips/active', requireAuth, requireRole('customer'), async (req: AuthedRequest, res) => {
  const rows = await db
    .select()
    .from(trips)
    .where(and(eq(trips.customerId, req.user!.id), eq(trips.status, 'active')))
    .orderBy(desc(trips.id))
    .limit(1);
  const trip = rows[0];
  if (!trip) return res.json({ trip: null });

  const driver = (await db.select().from(users).where(eq(users.id, trip.driverId)).limit(1))[0];
  const profile = (
    await db.select().from(driverProfiles).where(eq(driverProfiles.userId, trip.driverId)).limit(1)
  )[0];
  const request = trip.requestId
    ? (await db.select().from(rideRequests).where(eq(rideRequests.id, trip.requestId)).limit(1))[0]
    : undefined;

  let from: { name: string; lat: number; lng: number } | undefined;
  let to: { name: string; lat: number; lng: number } | undefined;
  if (request) {
    const locs = await db
      .select()
      .from(locations)
      .where(inArray(locations.id, [request.fromLocationId, request.toLocationId]));
    const f = locs.find((l) => l.id === request.fromLocationId);
    const t = locs.find((l) => l.id === request.toLocationId);
    if (f) from = { name: f.name, lat: f.lat, lng: f.lng };
    if (t) to = { name: t.name, lat: t.lat, lng: t.lng };
  }

  res.json({
    trip: {
      ...trip,
      from,
      to,
      driver: {
        id: driver?.id,
        name: driver?.name,
        phone: driver?.phone,
        rating: driver?.rating,
        plate: profile?.plate,
        car: [profile?.carMake, profile?.carModel].filter(Boolean).join(' '),
        color: profile?.carColor,
        lat: profile?.lat,
        lng: profile?.lng,
      },
    },
  });
});

/** Ride history. */
ridesRouter.get('/trips', requireAuth, async (req: AuthedRequest, res) => {
  const rows = await db
    .select()
    .from(trips)
    .where(eq(trips.customerId, req.user!.id))
    .orderBy(desc(trips.id))
    .limit(50);
  res.json({ trips: rows });
});

/** Emergency contact. In production this also notifies the operations team. */
ridesRouter.post('/trips/sos', requireAuth, requireRole('customer'), async (req: AuthedRequest, res) => {
  const active = await db
    .select({ id: trips.id, driverId: trips.driverId })
    .from(trips)
    .where(and(eq(trips.customerId, req.user!.id), eq(trips.status, 'active')))
    .limit(1);
  if (!active.length) return res.status(400).json({ error: 'You have no active ride.' });

  const { sosAlerts } = await import('../db/schema.js');
  await db.insert(sosAlerts).values({
    tripId: active[0]!.id,
    raisedBy: req.user!.id,
    lat: req.body?.lat ?? null,
    lng: req.body?.lng ?? null,
  });

  const { events } = await import('../lib/events.js');
  events.emit('sos', { tripId: active[0]!.id, customerId: req.user!.id, driverId: active[0]!.driverId });
  res.json({ ok: true, message: 'Help is on the way. Our support team has been notified.' });
});
