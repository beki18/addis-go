import { Router } from 'express';
import { and, count, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.js';
import {
  adminAuditLog,
  bids,
  disputes,
  driverDocuments,
  driverProfiles,
  locations,
  payments,
  plans,
  ratings,
  rideRequests,
  settings,
  subscriptions,
  tickets,
  trips,
  users,
  verificationChecks,
} from '../db/schema.js';
import { requireAuth, requireRole, type AuthedRequest } from '../lib/auth.js';
import { paramInt } from '../lib/http.js';
import { addMonths } from '../lib/crypto.js';
import { allSettings, setSetting } from '../services/estimate.js';
import { storage } from '../services/storage.js';
import { activeSubscriptionFor } from '../services/driverProfile.js';

export const adminRouter = Router();

adminRouter.use(requireAuth, requireRole('admin'));

async function audit(
  adminId: number,
  action: string,
  entity: string,
  entityId: string | number,
  meta?: Record<string, unknown>,
) {
  await db.insert(adminAuditLog).values({
    adminId,
    action,
    entity,
    entityId: String(entityId),
    meta: meta ?? null,
  });
}

/* ------------------------------ overview ------------------------------ */

adminRouter.get('/overview', async (req: AuthedRequest, res) => {
  const since = new Date(Date.now() - 30 * 86400_000);

  const [customers] = await db
    .select({ n: count() })
    .from(users)
    .where(and(eq(users.role, 'customer'), gte(users.createdAt, since)));

  const [driversTotal] = await db
    .select({ n: count() })
    .from(users)
    .where(eq(users.role, 'driver'));

  const [pending] = await db
    .select({ n: count() })
    .from(driverProfiles)
    .where(eq(driverProfiles.verification, 'pending'));

  const [autoPass] = await db
    .select({ n: count() })
    .from(driverProfiles)
    .where(eq(driverProfiles.verification, 'auto_pass'));

  const [online] = await db
    .select({ n: count() })
    .from(driverProfiles)
    .where(eq(driverProfiles.online, true));

  const [requests24h] = await db
    .select({ n: count() })
    .from(rideRequests)
    .where(gte(rideRequests.createdAt, new Date(Date.now() - 86400_000)));

  const [tripsCompleted] = await db
    .select({ n: count() })
    .from(trips)
    .where(eq(trips.status, 'completed'));

  const [activeTrips] = await db
    .select({ n: count() })
    .from(trips)
    .where(eq(trips.status, 'active'));

  const [openTickets] = await db
    .select({ n: count() })
    .from(tickets)
    .where(eq(tickets.status, 'open'));

  const [openDisputes] = await db
    .select({ n: count() })
    .from(disputes)
    .where(inArray(disputes.status, ['open', 'under_review']));

  const [pendingPayments] = await db
    .select({ n: count() })
    .from(payments)
    .where(eq(payments.status, 'pending'));

  /* revenue = approved payments only */
  const [revenue] = await db
    .select({ total: sql<number>`coalesce(sum(${payments.amountBirr}), 0)` })
    .from(payments)
    .where(eq(payments.status, 'approved'));

  const [revenue30] = await db
    .select({ total: sql<number>`coalesce(sum(${payments.amountBirr}), 0)` })
    .from(payments)
    .where(and(eq(payments.status, 'approved'), gte(payments.createdAt, since)));

  const [avgRating] = await db
    .select({ avg: sql<number>`coalesce(avg(${ratings.stars}), 0)` })
    .from(ratings);

  res.json({
    kpis: {
      customers30d: customers!.n,
      driversTotal: driversTotal!.n,
      driversPending: pending!.n,
      driversAutoPass: autoPass!.n,
      driversOnline: online!.n,
      requests24h: requests24h!.n,
      tripsCompleted: tripsCompleted!.n,
      tripsActive: activeTrips!.n,
      openTickets: openTickets!.n,
      openDisputes: openDisputes!.n,
      pendingPayments: pendingPayments!.n,
      revenueBirr: Number(revenue!.total),
      revenue30dBirr: Number(revenue30!.total),
      avgRating: Number(Number(avgRating!.avg).toFixed(2)),
    },
  });
});

/* ------------------------ verification queue ------------------------- */

adminRouter.get('/drivers', async (req: AuthedRequest, res) => {
  const status = req.query.status as string | undefined;

  const conditions = [];
  if (status && status !== 'all') conditions.push(eq(driverProfiles.verification, status as never));

  const rows = await db
    .select({
      userId: users.id,
      name: users.name,
      phone: users.phone,
      fayda: users.fayda,
      rating: users.rating,
      tripsDone: users.tripsDone,
      createdAt: users.createdAt,
      profile: driverProfiles,
    })
    .from(driverProfiles)
    .innerJoin(users, eq(users.id, driverProfiles.userId))
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(driverProfiles.userId))
    .limit(200);

  const docs = rows.length
    ? await db
        .select()
        .from(driverDocuments)
        .where(inArray(driverDocuments.driverId, rows.map((r) => r.userId)))
    : [];
  const checks = rows.length
    ? await db
        .select()
        .from(verificationChecks)
        .where(inArray(verificationChecks.driverId, rows.map((r) => r.userId)))
        .orderBy(desc(verificationChecks.id))
    : [];
  const subs = rows.length
    ? await db
        .select()
        .from(subscriptions)
        .where(inArray(subscriptions.driverId, rows.map((r) => r.userId)))
    : [];

  res.json({
    drivers: rows.map((r) => ({
      userId: r.userId,
      name: r.name,
      phone: r.phone,
      fayda: r.fayda,
      rating: Number(r.rating),
      tripsDone: r.tripsDone,
      createdAt: r.createdAt,
      licenseNo: r.profile.licenseNo,
      plate: r.profile.plate,
      carMake: r.profile.carMake,
      carModel: r.profile.carModel,
      carColor: r.profile.carColor,
      verification: r.profile.verification,
      verifiedAt: r.profile.verifiedAt,
      rejectedReason: r.profile.rejectedReason,
      online: r.profile.online,
      lat: r.profile.lat,
      lng: r.profile.lng,
      documents: docs
        .filter((d) => d.driverId === r.userId)
        .map((d) => ({
          id: d.id,
          kind: d.kind,
          url: storage.url(d.storageKey),
          mimeType: d.mimeType,
          sizeBytes: d.sizeBytes,
        })),
      checks: checks
        .filter((c) => c.driverId === r.userId)
        .map((c) => ({
          id: c.id,
          provider: c.provider,
          status: c.status,
          confidence: c.confidence,
          detectedMake: c.detectedMake,
          detectedModel: c.detectedModel,
          detectedColor: c.detectedColor,
          detectedPlate: c.detectedPlate,
          plateMatch: c.plateMatch,
          reasons: c.reasons,
          createdAt: c.createdAt,
        })),
      subscriptions: subs
        .filter((s) => s.driverId === r.userId)
        .map((s) => ({
          id: s.id,
          months: s.months,
          amountBirr: s.amountBirr,
          status: s.status,
          startsAt: s.startsAt,
          expiresAt: s.expiresAt,
        })),
    })),
  });
});

const verifySchema = z.object({
  approve: z.boolean(),
  reason: z.string().trim().max(500).optional(),
});

adminRouter.post('/drivers/:id/verify', async (req: AuthedRequest, res) => {
  const driverId = paramInt(req.params.id);
  if (!driverId) return res.status(400).json({ error: 'Invalid driver id.' });
  const parsed = verifySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid request.' });

  const rows = await db
    .select()
    .from(driverProfiles)
    .where(eq(driverProfiles.userId, driverId))
    .limit(1);
  const profile = rows[0];
  if (!profile) return res.status(404).json({ error: 'Driver not found.' });

  if (parsed.data.approve) {
    await db
      .update(driverProfiles)
      .set({
        verification: 'approved',
        verifiedAt: new Date(),
        rejectedReason: null,
      })
      .where(eq(driverProfiles.userId, driverId));
    await audit(req.user!.id, 'driver.approve', 'driver', driverId, {
      previous: profile.verification,
    });
    res.json({ ok: true, status: 'approved' });
    return;
  }

  const reason = parsed.data.reason?.trim() || 'Documents did not meet the requirements.';
  await db
    .update(driverProfiles)
    .set({ verification: 'rejected', rejectedReason: reason, online: false })
    .where(eq(driverProfiles.userId, driverId));
  await audit(req.user!.id, 'driver.reject', 'driver', driverId, { reason });

  res.json({ ok: true, status: 'rejected', reason });
});

/* ----------------------------- payments ------------------------------ */

adminRouter.get('/payments', async (req: AuthedRequest, res) => {
  const status = (req.query.status as string) || 'pending';

  const rows = await db
    .select({
      payment: payments,
      driverName: users.name,
      driverPhone: users.phone,
    })
    .from(payments)
    .innerJoin(users, eq(users.id, payments.driverId))
    .where(status === 'all' ? undefined : eq(payments.status, status as never))
    .orderBy(desc(payments.id))
    .limit(200);

  const docs = rows.length
    ? await db
        .select()
        .from(driverDocuments)
        .where(
          inArray(
            driverDocuments.id,
            rows.map((r) => r.payment.receiptDocId).filter((v): v is number => v != null),
          ),
        )
    : [];

  res.json({
    payments: rows.map((r) => {
      const doc = docs.find((d) => d.id === r.payment.receiptDocId);
      return {
        ...r.payment,
        driverName: r.driverName,
        driverPhone: r.driverPhone,
        receiptUrl: doc ? storage.url(doc.storageKey) : null,
      };
    }),
  });
});

const paymentDecisionSchema = z.object({
  approve: z.boolean(),
  note: z.string().trim().max(500).optional(),
});

/**
 * Approving a payment activates the subscription: it gets a start date and an
 * expiry date, and the driver can go online. This is the only path that makes
 * a subscription active.
 */
adminRouter.post('/payments/:id/decision', async (req: AuthedRequest, res) => {
  const paymentId = paramInt(req.params.id);
  if (!paymentId) return res.status(400).json({ error: 'Invalid payment id.' });
  const parsed = paymentDecisionSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid request.' });

  const rows = await db.select().from(payments).where(eq(payments.id, paymentId)).limit(1);
  const paymentRow = rows[0];
  if (!paymentRow) return res.status(404).json({ error: 'Payment not found.' });
  if (paymentRow.status !== 'pending') {
    return res.status(400).json({ error: 'This payment was already reviewed.' });
  }

  if (!parsed.data.approve) {
    await db
      .update(payments)
      .set({
        status: 'rejected',
        reviewedBy: req.user!.id,
        reviewedAt: new Date(),
        reviewNote: parsed.data.note ?? null,
      })
      .where(eq(payments.id, paymentId));

    if (paymentRow.subscriptionId) {
      await db
        .update(subscriptions)
        .set({ status: 'cancelled' })
        .where(eq(subscriptions.id, paymentRow.subscriptionId));
    }

    await audit(req.user!.id, 'payment.reject', 'payment', paymentId, {
      note: parsed.data.note,
    });
    res.json({ ok: true, status: 'rejected' });
    return;
  }

  await db
    .update(payments)
    .set({
      status: 'approved',
      reviewedBy: req.user!.id,
      reviewedAt: new Date(),
      reviewNote: parsed.data.note ?? null,
    })
    .where(eq(payments.id, paymentId));

  if (paymentRow.subscriptionId) {
    const subRows = await db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.id, paymentRow.subscriptionId))
      .limit(1);
    const sub = subRows[0];
    if (sub) {
      /* extend from the later of now and the current expiry, so renewing early
         never loses paid days */
      const base = sub.expiresAt && sub.expiresAt.getTime() > Date.now() ? sub.expiresAt : new Date();
      const startsAt = new Date();
      const expiresAt = addMonths(base, sub.months);
      await db
        .update(subscriptions)
        .set({ status: 'active', startsAt, expiresAt })
        .where(eq(subscriptions.id, sub.id));
    }
  }

  await audit(req.user!.id, 'payment.approve', 'payment', paymentId, {
    driverId: paymentRow.driverId,
    amountBirr: paymentRow.amountBirr,
  });

  res.json({ ok: true, status: 'approved' });
});

/* --------------------------- subscriptions --------------------------- */

adminRouter.get('/subscriptions', async (req: AuthedRequest, res) => {
  const rows = await db
    .select({
      subscription: subscriptions,
      driverName: users.name,
      driverPhone: users.phone,
    })
    .from(subscriptions)
    .innerJoin(users, eq(users.id, subscriptions.driverId))
    .orderBy(desc(subscriptions.id))
    .limit(300);

  res.json({
    subscriptions: rows.map((r) => ({
      ...r.subscription,
      driverName: r.driverName,
      driverPhone: r.driverPhone,
      expired: r.subscription.expiresAt ? r.subscription.expiresAt.getTime() < Date.now() : false,
    })),
  });
});

/** Grant a subscription directly (goodwill, offline payment). */
const grantSchema = z.object({
  driverId: z.number().int().positive(),
  months: z.union([z.literal(1), z.literal(3), z.literal(6)]),
  amountBirr: z.number().int().min(0).optional(),
});

adminRouter.post('/subscriptions/grant', async (req: AuthedRequest, res) => {
  const parsed = grantSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Choose a driver and a plan length.' });

  const planRows = await db.select().from(plans).where(eq(plans.months, parsed.data.months)).limit(1);
  const plan = planRows[0];
  if (!plan) return res.status(400).json({ error: 'Unknown plan.' });

  const startsAt = new Date();
  const expiresAt = addMonths(startsAt, parsed.data.months);

  const [sub] = await db
    .insert(subscriptions)
    .values({
      driverId: parsed.data.driverId,
      months: parsed.data.months,
      amountBirr: parsed.data.amountBirr ?? plan.priceBirr,
      status: 'active',
      method: 'cash',
      startsAt,
      expiresAt,
    })
    .returning();

  await audit(req.user!.id, 'subscription.grant', 'subscription', sub!.id, {
    driverId: parsed.data.driverId,
  });
  res.json({ ok: true, subscription: sub });
});

/* ------------------------------ requests ----------------------------- */

adminRouter.get('/requests', async (req: AuthedRequest, res) => {
  const rows = await db
    .select({
      request: rideRequests,
      customerName: users.name,
    })
    .from(rideRequests)
    .innerJoin(users, eq(users.id, rideRequests.customerId))
    .orderBy(desc(rideRequests.id))
    .limit(100);

  const ids = rows.map((r) => r.request.id);
  const bidRows = ids.length
    ? await db
        .select({
          requestId: bids.requestId,
          n: count(),
          min: sql<number>`min(${bids.amountBirr})`,
        })
        .from(bids)
        .where(inArray(bids.requestId, ids))
        .groupBy(bids.requestId)
    : [];

  res.json({
    requests: rows.map((r) => {
      const agg = bidRows.find((b) => b.requestId === r.request.id);
      return {
        ...r.request,
        customerName: r.customerName,
        bidCount: agg?.n ?? 0,
        minBid: agg?.min ?? null,
      };
    }),
  });
});

/* -------------------------------- trips ------------------------------ */

adminRouter.get('/trips', async (req: AuthedRequest, res) => {
  const rows = await db
    .select({
      trip: trips,
      customerName: users.name,
    })
    .from(trips)
    .innerJoin(users, eq(users.id, trips.customerId))
    .orderBy(desc(trips.id))
    .limit(100);

  const driverIds = [...new Set(rows.map((r) => r.trip.driverId))];
  const driverRows = driverIds.length
    ? await db
        .select({
          id: users.id,
          name: users.name,
          phone: users.phone,
          plate: driverProfiles.plate,
        })
        .from(users)
        .leftJoin(driverProfiles, eq(driverProfiles.userId, users.id))
        .where(inArray(users.id, driverIds))
    : [];

  res.json({
    trips: rows.map((r) => {
      const d = driverRows.find((x) => x.id === r.trip.driverId);
      return { ...r.trip, customerName: r.customerName, driverName: d?.name, driverPhone: d?.phone, plate: d?.plate };
    }),
  });
});

/* ------------------------------ disputes ----------------------------- */

adminRouter.get('/disputes', async (req: AuthedRequest, res) => {
  const rows = await db
    .select({
      dispute: disputes,
      trip: trips,
    })
    .from(disputes)
    .innerJoin(trips, eq(trips.id, disputes.tripId))
    .orderBy(desc(disputes.id))
    .limit(100);

  const userIds = [...new Set(rows.flatMap((r) => [r.dispute.raisedBy, r.trip.customerId, r.trip.driverId]))];
  const userRows = userIds.length
    ? await db.select().from(users).where(inArray(users.id, userIds))
    : [];

  res.json({
    disputes: rows.map((r) => ({
      ...r.dispute,
      trip: r.trip,
      raisedByName: userRows.find((u) => u.id === r.dispute.raisedBy)?.name,
      customerName: userRows.find((u) => u.id === r.trip.customerId)?.name,
      driverName: userRows.find((u) => u.id === r.trip.driverId)?.name,
    })),
  });
});

const disputeSchema = z.object({
  status: z.enum(['open', 'under_review', 'resolved']),
  resolution: z.string().trim().max(2000).optional(),
});

adminRouter.post('/disputes/:id/resolve', async (req: AuthedRequest, res) => {
  const disputeId = paramInt(req.params.id);
  if (!disputeId) return res.status(400).json({ error: 'Invalid dispute id.' });
  const parsed = disputeSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid request.' });

  const resolved = parsed.data.status === 'resolved';
  await db
    .update(disputes)
    .set({
      status: parsed.data.status,
      resolution: parsed.data.resolution ?? null,
      resolvedBy: resolved ? req.user!.id : null,
      resolvedAt: resolved ? new Date() : null,
    })
    .where(eq(disputes.id, disputeId));

  await audit(req.user!.id, 'dispute.resolve', 'dispute', disputeId, parsed.data);
  res.json({ ok: true });
});

/* ------------------------------- tickets ----------------------------- */

adminRouter.get('/tickets', async (req: AuthedRequest, res) => {
  const rows = await db
    .select({
      ticket: tickets,
      userName: users.name,
      userPhone: users.phone,
    })
    .from(tickets)
    .innerJoin(users, eq(users.id, tickets.userId))
    .orderBy(desc(tickets.id))
    .limit(200);

  res.json({
    tickets: rows.map((r) => ({ ...r.ticket, userName: r.userName, userPhone: r.userPhone })),
  });
});

const replySchema = z.object({ reply: z.string().trim().min(2).max(4000) });

adminRouter.post('/tickets/:id/reply', async (req: AuthedRequest, res) => {
  const ticketId = paramInt(req.params.id);
  if (!ticketId) return res.status(400).json({ error: 'Invalid ticket id.' });
  const parsed = replySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Write a reply first.' });

  await db
    .update(tickets)
    .set({
      reply: parsed.data.reply,
      status: 'answered',
      repliedBy: req.user!.id,
      repliedAt: new Date(),
    })
    .where(eq(tickets.id, ticketId));

  await audit(req.user!.id, 'ticket.reply', 'ticket', ticketId);
  res.json({ ok: true });
});

/* --------------------------- plans & settings ------------------------ */

adminRouter.get('/plans', async (req: AuthedRequest, res) => {
  const rows = await db.select().from(plans).orderBy(plans.months);
  res.json({ plans: rows, settings: await allSettings() });
});

const planSchema = z.object({
  months: z.union([z.literal(1), z.literal(3), z.literal(6)]),
  priceBirr: z.number().int().min(0, 'Price cannot be negative.'),
  label: z.string().trim().max(40).optional(),
  active: z.boolean().optional(),
});

adminRouter.post('/plans', async (req: AuthedRequest, res) => {
  const parsed = planSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid plan.' });
  }

  const existing = await db.select().from(plans).where(eq(plans.months, parsed.data.months)).limit(1);
  if (existing.length) {
    await db
      .update(plans)
      .set({
        priceBirr: parsed.data.priceBirr,
        label: parsed.data.label ?? existing[0]!.label,
        active: parsed.data.active ?? existing[0]!.active,
      })
      .where(eq(plans.months, parsed.data.months));
  } else {
    await db.insert(plans).values({
      months: parsed.data.months,
      priceBirr: parsed.data.priceBirr,
      label: parsed.data.label ?? null,
      active: parsed.data.active ?? true,
    });
  }

  await audit(req.user!.id, 'plan.update', 'plan', parsed.data.months, parsed.data);
  res.json({ ok: true });
});

const estimateSettingsSchema = z.object({
  estimate_base: z.number().int().min(0),
  estimate_per_km: z.number().int().min(0),
});

adminRouter.post('/settings/estimate', async (req: AuthedRequest, res) => {
  const parsed = estimateSettingsSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid pricing values.' });

  await setSetting('estimate_base', String(parsed.data.estimate_base));
  await setSetting('estimate_per_km', String(parsed.data.estimate_per_km));
  await audit(req.user!.id, 'settings.estimate', 'settings', 'estimate', parsed.data);
  res.json({ ok: true });
});

/* ------------------------------- users ------------------------------- */

adminRouter.get('/users', async (req: AuthedRequest, res) => {
  const rows = await db
    .select()
    .from(users)
    .orderBy(desc(users.id))
    .limit(200);
  res.json({ users: rows.map((u) => ({ ...u, passwordHash: undefined })) });
});

const userStatusSchema = z.object({ status: z.enum(['active', 'suspended', 'disabled']) });

adminRouter.post('/users/:id/status', async (req: AuthedRequest, res) => {
  const userId = paramInt(req.params.id);
  if (!userId) return res.status(400).json({ error: 'Invalid user id.' });
  const parsed = userStatusSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid status.' });
  if (userId === req.user!.id) {
    return res.status(400).json({ error: 'You cannot change your own account status.' });
  }

  await db
    .update(users)
    .set({ status: parsed.data.status, updatedAt: new Date() })
    .where(eq(users.id, userId));
  await audit(req.user!.id, 'user.status', 'user', userId, parsed.data);
  res.json({ ok: true });
});

/* ------------------------------- audit ------------------------------- */

adminRouter.get('/audit', async (req: AuthedRequest, res) => {
  const rows = await db.select().from(adminAuditLog).orderBy(desc(adminAuditLog.id)).limit(200);
  res.json({ audit: rows });
});

/* ------------------------------ locations ---------------------------- */

adminRouter.get('/locations', async (req: AuthedRequest, res) => {
  const rows = await db.select().from(locations).orderBy(locations.name);
  res.json({ locations: rows });
});

const locationSchema = z.object({
  name: z.string().trim().min(2).max(80),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

adminRouter.post('/locations', async (req: AuthedRequest, res) => {
  const parsed = locationSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid location.' });

  await db
    .insert(locations)
    .values(parsed.data)
    .onConflictDoUpdate({ target: locations.name, set: { lat: parsed.data.lat, lng: parsed.data.lng } });
  await audit(req.user!.id, 'location.upsert', 'location', parsed.data.name);
  res.json({ ok: true });
});

void lte;
void activeSubscriptionFor;
