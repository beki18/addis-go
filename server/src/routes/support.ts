import { Router } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.js';
import { disputes, ratings, tickets, trips } from '../db/schema.js';
import { requireAuth, type AuthedRequest } from '../lib/auth.js';
import { events } from '../lib/events.js';

export const supportRouter = Router();

const ticketSchema = z.object({
  subject: z.string().trim().min(3, 'Choose a subject.').max(120),
  body: z.string().trim().min(5, 'Tell us what happened.').max(4000),
});

supportRouter.post('/tickets', requireAuth, async (req: AuthedRequest, res) => {
  const parsed = ticketSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Check your message.' });
  }

  const inserted = await db
    .insert(tickets)
    .values({
      userId: req.user!.id,
      subject: parsed.data.subject,
      body: parsed.data.body,
    })
    .returning();

  events.emit('ticket:new', { ticketId: inserted[0]!.id, userId: req.user!.id });
  res.json({ ok: true, ticket: inserted[0] });
});

supportRouter.get('/tickets/mine', requireAuth, async (req: AuthedRequest, res) => {
  const rows = await db
    .select()
    .from(tickets)
    .where(eq(tickets.userId, req.user!.id))
    .orderBy(desc(tickets.id));
  res.json({ tickets: rows });
});

const rateSchema = z.object({
  tripId: z.number().int().positive(),
  stars: z.number().int().min(1).max(5),
});

supportRouter.post('/trips/rate', requireAuth, async (req: AuthedRequest, res) => {
  const parsed = rateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Choose a rating from 1 to 5.' });

  const tripRows = await db.select().from(trips).where(eq(trips.id, parsed.data.tripId)).limit(1);
  const trip = tripRows[0];
  if (!trip) return res.status(400).json({ error: 'Trip not found.' });
  if (trip.status !== 'completed') return res.status(400).json({ error: 'You can rate after the trip ends.' });

  const existing = await db
    .select({ id: ratings.id })
    .from(ratings)
    .where(and(eq(ratings.tripId, trip.id), eq(ratings.raterId, req.user!.id)))
    .limit(1);
  if (existing.length) return res.status(400).json({ error: 'You already rated this trip.' });

  const rateeId = trip.customerId === req.user!.id ? trip.driverId : trip.customerId;
  if (trip.customerId !== req.user!.id && trip.driverId !== req.user!.id) {
    return res.status(403).json({ error: 'That trip is not yours.' });
  }

  await db.insert(ratings).values({
    tripId: trip.id,
    raterId: req.user!.id,
    rateeId,
    stars: parsed.data.stars,
  });

  await recomputeRating(rateeId);
  res.json({ ok: true });
});

/** Average of the ratings this user received. */
async function recomputeRating(userId: number) {
  const rows = await db
    .select({ stars: ratings.stars })
    .from(ratings)
    .where(eq(ratings.rateeId, userId));
  if (!rows.length) return;
  const avg = rows.reduce((sum, r) => sum + r.stars, 0) / rows.length;
  const { users } = await import('../db/schema.js');
  await db
    .update(users)
    .set({ rating: Number(avg.toFixed(2)), updatedAt: new Date() })
    .where(eq(users.id, userId));
}

const disputeSchema = z.object({
  tripId: z.number().int().positive(),
  reason: z.string().trim().min(5, 'Tell us what went wrong.').max(2000),
});

/** Raise a dispute on a completed ride (overcharge, safety, no-show...). */
supportRouter.post('/disputes', requireAuth, async (req: AuthedRequest, res) => {
  const parsed = disputeSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Check your message.' });
  }

  const tripRows = await db.select().from(trips).where(eq(trips.id, parsed.data.tripId)).limit(1);
  const trip = tripRows[0];
  if (!trip) return res.status(400).json({ error: 'Trip not found.' });
  if (trip.customerId !== req.user!.id && trip.driverId !== req.user!.id) {
    return res.status(403).json({ error: 'That trip is not yours.' });
  }

  const existing = await db
    .select({ id: disputes.id })
    .from(disputes)
    .where(eq(disputes.tripId, trip.id))
    .limit(1);
  if (existing.length) return res.status(400).json({ error: 'A dispute is already open for this trip.' });

  await db.insert(disputes).values({
    tripId: trip.id,
    raisedBy: req.user!.id,
    reason: parsed.data.reason,
  });
  await db.update(trips).set({ status: 'disputed' }).where(eq(trips.id, trip.id));

  events.emit('dispute:new', { tripId: trip.id });
  res.json({ ok: true, message: 'Our support team will review this trip.' });
});
