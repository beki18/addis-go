import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import { sql, sql as dsql } from 'drizzle-orm';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.js';
import {
  bids,
  driverDocuments,
  driverProfiles,
  locations,
  rideRequests,
  subscriptions,
  trips,
  users,
  verificationChecks,
} from '../db/schema.js';
import { alias } from 'drizzle-orm/pg-core';

const customer = alias(users, 'customer');
const locationsFrom = alias(locations, 'loc_from');
const locationsTo = alias(locations, 'loc_to');
import { requireAuth, requireRole, type AuthedRequest } from '../lib/auth.js';
import { isValidFayda, normalizeFayda, normalizePlate } from '../lib/validators.js';
import { buildKey, storage } from '../services/storage.js';
import { vision } from '../services/vision.js';
import { driverProfileFor } from '../services/driverProfile.js';
import { events } from '../lib/events.js';

export const driverRouter = Router();

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_VIDEO_BYTES = 40 * 1024 * 1024;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_VIDEO_BYTES, files: 12 },
  fileFilter: (_req, file, cb) => {
    const ok =
      file.mimetype.startsWith('image/') ||
      file.mimetype.startsWith('video/') ||
      file.mimetype === 'application/pdf';
    cb(null, ok);
  },
});

const applyLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many applications. Try again later.' },
});

/**
 * Driver registration.
 *
 * Multipart upload containing the real files:
 *   faydaPhoto, licensePhoto, carPhotos[] (2-6), carVideo
 * plus the declared licence number, plate and Fayda.
 *
 * The photos are stored, then the vision provider reads them to detect the
 * vehicle and compare the plate with the declared one. The result is stored
 * for the admin review queue.
 */
driverRouter.post(
  '/apply',
  requireAuth,
  applyLimiter,
  upload.fields([
    { name: 'faydaPhoto', maxCount: 1 },
    { name: 'licensePhoto', maxCount: 1 },
    { name: 'carPhotos', maxCount: 6 },
    { name: 'carVideo', maxCount: 1 },
  ]),
  async (req: AuthedRequest, res) => {
    /*
     * A customer may apply. A driver whose application was rejected may
     * apply again with corrected documents. Anyone else is refused.
     */
    if (req.user!.role === 'admin') {
      return res.status(403).json({ error: 'You do not have access to this action.' });
    }
    if (req.user!.role === 'driver') {
      const prior = await db
        .select({ verification: driverProfiles.verification })
        .from(driverProfiles)
        .where(eq(driverProfiles.userId, req.user!.id))
        .limit(1);
      if (prior[0]?.verification !== 'rejected') {
        return res.status(409).json({ error: 'You have already applied. An admin is reviewing it.' });
      }
    }

    const files = req.files as Record<string, Express.Multer.File[]> | undefined;
    const faydaPhoto = files?.faydaPhoto?.[0];
    const licensePhoto = files?.licensePhoto?.[0];
    const carPhotos = files?.carPhotos ?? [];
    const carVideo = files?.carVideo?.[0];

    const field = z
      .object({
        name: z.string().trim().min(2, 'Enter your full name.').max(80),
        fayda: z.string().trim().min(1, 'Fayda is required.').max(32),
        licenseNo: z.string().trim().min(4, 'Enter your driving licence number.').max(40),
        plate: z.string().trim().min(2, 'Enter the vehicle plate number.').max(20),
      })
      .safeParse(req.body);

    if (!field.success) {
      return res.status(400).json({ error: field.error.issues[0]?.message ?? 'Check your details.' });
    }

    const fayda = normalizeFayda(field.data.fayda);
    if (!fayda || !isValidFayda(field.data.fayda)) {
      return res.status(400).json({ error: 'Fayda must be 12 digits.' });
    }

    const plate = normalizePlate(field.data.plate);
    if (!plate) {
      return res.status(400).json({ error: 'Enter a valid Ethiopian plate, e.g. AA 12345.' });
    }

    if (!faydaPhoto) return res.status(400).json({ error: 'Upload a photo of your Fayda card.' });
    if (!licensePhoto) return res.status(400).json({ error: 'Upload a photo of your driving licence.' });
    if (carPhotos.length < 2) {
      return res.status(400).json({ error: 'Upload at least 2 clear photos of the car.' });
    }

    const existing = await db
      .select({ id: driverProfiles.userId, verification: driverProfiles.verification })
      .from(driverProfiles)
      .where(eq(driverProfiles.userId, req.user!.id))
      .limit(1);
    if (existing.length && existing[0]!.verification !== 'rejected') {
      return res.status(409).json({ error: 'You have already applied. An admin is reviewing it.' });
    }
    const isReapply = existing.length === 1;

    const faydaClash = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.fayda, fayda))
      .limit(1);
    if (faydaClash.length && faydaClash[0]!.id !== req.user!.id) {
      return res.status(409).json({ error: 'That Fayda number is already registered.' });
    }

    /* ---- store the documents ---- */
    const driverId = req.user!.id;
    const stored: Array<{ kind: 'fayda' | 'license' | 'car_photo' | 'car_video'; key: string; mime: string; size: number }> = [];

    const put = async (file: Express.Multer.File, kind: 'fayda' | 'license' | 'car_photo' | 'car_video') => {
      const key = buildKey({
        scope: 'drivers',
        id: driverId,
        kind,
        ext: (file.originalname.split('.').pop() ?? 'bin'),
      });
      const obj = await storage.put(key, file.buffer, file.mimetype);
      stored.push({ kind, key: obj.key, mime: obj.mimeType, size: obj.sizeBytes });
      return obj;
    };

    try {
      await put(faydaPhoto, 'fayda');
      await put(licensePhoto, 'license');
      for (const photo of carPhotos) await put(photo, 'car_photo');
      if (carVideo) await put(carVideo, 'car_video');
    } catch (err) {
      console.error('storage failure', err);
      return res.status(500).json({ error: 'We could not save your files. Try again.' });
    }

    /* on a re-application the earlier documents are superseded */
    if (isReapply) {
      await db
        .delete(driverDocuments)
        .where(
          and(
            eq(driverDocuments.driverId, driverId),
            sql`${driverDocuments.kind} <> 'receipt'`,
          ),
        );
    }

    for (const doc of stored) {
      await db.insert(driverDocuments).values({
        driverId,
        kind: doc.kind,
        storageKey: doc.key,
        mimeType: doc.mime,
        sizeBytes: doc.size,
      });
    }

    /* ---- run the vehicle check ---- */
    const toVision = (file?: Express.Multer.File) =>
      file ? { base64: file.buffer.toString('base64'), mimeType: file.mimetype } : undefined;

    let check;
    try {
      check = await vision.check({
        declaredPlate: plate,
        licenseNo: field.data.licenseNo,
        fayda,
        carPhotos: carPhotos.map((p) => ({ base64: p.buffer.toString('base64'), mimeType: p.mimetype })),
        licensePhoto: toVision(licensePhoto),
        videoFrames: carVideo ? [{ base64: carVideo.buffer.toString('base64'), mimeType: carVideo.mimetype }] : [],
      });
    } catch (err) {
      console.error('vision failure', err);
      check = {
        provider: vision.name,
        status: 'review' as const,
        confidence: 0,
        detectedMake: null,
        detectedModel: null,
        detectedColor: null,
        detectedPlate: null,
        plateMatch: false,
        reasons: ['The automated check could not run. An admin must review this application.'],
        raw: { error: String(err) },
      };
    }

    await db.insert(verificationChecks).values({
      driverId,
      provider: check.provider,
      status: check.status,
      confidence: check.confidence,
      detectedMake: check.detectedMake,
      detectedModel: check.detectedModel,
      detectedColor: check.detectedColor,
      detectedPlate: check.detectedPlate,
      plateMatch: check.plateMatch,
      reasons: check.reasons,
      raw: check.raw,
    });

    /* A rejected check means the documents contradict each other. */
    if (check.status === 'rejected') {
      return res.status(400).json({
        error: 'Your documents did not match. Check the plate number and photos, then apply again.',
        reasons: check.reasons,
      });
    }

    const verification = check.status === 'auto_pass' ? 'auto_pass' : 'pending';

    await db
      .update(users)
      .set({ role: 'driver', name: field.data.name, fayda, updatedAt: new Date() })
      .where(eq(users.id, driverId));

    if (isReapply) {
      await db
        .update(driverProfiles)
        .set({
          licenseNo: field.data.licenseNo,
          plate,
          carMake: check.detectedMake ?? '',
          carModel: check.detectedModel ?? '',
          carColor: check.detectedColor ?? '',
          verification,
          rejectedReason: null,
          verifiedAt: null,
        })
        .where(eq(driverProfiles.userId, driverId));
    } else {
      await db.insert(driverProfiles).values({
        userId: driverId,
        licenseNo: field.data.licenseNo,
        plate,
        carMake: check.detectedMake ?? '',
        carModel: check.detectedModel ?? '',
        carColor: check.detectedColor ?? '',
        verification,
      });
    }

    res.json({
      ok: true,
      status: verification,
      check: {
        provider: check.provider,
        status: check.status,
        confidence: check.confidence,
        detectedMake: check.detectedMake,
        detectedModel: check.detectedModel,
        detectedColor: check.detectedColor,
        detectedPlate: check.detectedPlate,
        plateMatch: check.plateMatch,
        reasons: check.reasons,
      },
      message:
        verification === 'auto_pass'
          ? 'Your documents passed the automatic check. Subscribe to start bidding.'
          : 'Application received. An admin will verify your documents shortly.',
    });
  },
);

/** Driver status: verification, subscription, earnings summary. */
driverRouter.get('/profile', requireAuth, requireRole('driver'), async (req: AuthedRequest, res) => {
  const profile = await driverProfileFor(req.user!.id);
  if (!profile) return res.status(404).json({ error: 'No driver profile found.' });
  res.json({ driver: profile });
});

/** Go online. Requires approval and an active subscription. */
driverRouter.post('/online', requireAuth, requireRole('driver'), async (req: AuthedRequest, res) => {
  const profile = await driverProfileFor(req.user!.id);
  if (!profile) return res.status(403).json({ error: 'Complete your driver registration first.' });
  if (profile.verification !== 'approved' && profile.verification !== 'auto_pass') {
    return res.status(403).json({ error: 'Your documents are still being verified.' });
  }
  if (!profile.subscriptionActive) {
    return res.status(403).json({ error: 'An active subscription is required to go online.' });
  }

  const body = z
    .object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) })
    .safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'Send your current location.' });

  await db
    .update(driverProfiles)
    .set({ online: true, lat: body.data.lat, lng: body.data.lng, lastSeenAt: new Date() })
    .where(eq(driverProfiles.userId, req.user!.id));

  res.json({ ok: true, online: true });
});

driverRouter.post('/offline', requireAuth, requireRole('driver'), async (req: AuthedRequest, res) => {
  await db
    .update(driverProfiles)
    .set({ online: false, lastSeenAt: new Date() })
    .where(eq(driverProfiles.userId, req.user!.id));
  res.json({ ok: true, online: false });
});

/** Live location ping while online. */
driverRouter.post('/location', requireAuth, requireRole('driver'), async (req: AuthedRequest, res) => {
  const body = z
    .object({
      lat: z.number().min(-90).max(90),
      lng: z.number().min(-180).max(180),
      heading: z.number().min(0).max(360).optional(),
    })
    .safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'Invalid location.' });

  await db
    .update(driverProfiles)
    .set({
      lat: body.data.lat,
      lng: body.data.lng,
      heading: body.data.heading ?? null,
      lastSeenAt: new Date(),
    })
    .where(eq(driverProfiles.userId, req.user!.id));

  res.json({ ok: true });
});

/** Open ride requests an online driver can bid on. */
driverRouter.get('/open-requests', requireAuth, requireRole('driver'), async (req: AuthedRequest, res) => {
  const profile = await driverProfileFor(req.user!.id);
  if (!profile?.online) return res.json({ requests: [], online: false });

  const requestRows = await db
    .select({
      id: rideRequests.id,
      offerBirr: rideRequests.offerBirr,
      estimateBirr: rideRequests.estimateBirr,
      distanceKm: rideRequests.distanceKm,
      paymentMethod: rideRequests.paymentMethod,
      createdAt: rideRequests.createdAt,
      fromName: locationsFrom.name,
      toName: locationsTo.name,
      customerName: customer.name,
      customerRating: customer.rating,
    })
    .from(rideRequests)
    .innerJoin(locationsFrom, eq(locationsFrom.id, rideRequests.fromLocationId))
    .innerJoin(locationsTo, eq(locationsTo.id, rideRequests.toLocationId))
    .innerJoin(customer, eq(customer.id, rideRequests.customerId))
    .where(and(eq(rideRequests.status, 'searching'), dsql`${customer.id} <> ${req.user!.id}`))
    .orderBy(desc(rideRequests.id))
    .limit(30);

  const ids = requestRows.map((r) => r.id);
  let myBids = new Map<number, number>();
  const minBids = new Map<number, { min: number; count: number }>();

  if (ids.length) {
    const bidRows = await db
      .select({
        requestId: bids.requestId,
        driverId: bids.driverId,
        amount: bids.amountBirr,
      })
      .from(bids)
      .where(dsql`${bids.requestId} IN ${ids}`);

    for (const row of bidRows) {
      if (row.driverId === req.user!.id) myBids.set(row.requestId, row.amount);
      const agg = minBids.get(row.requestId);
      if (!agg) minBids.set(row.requestId, { min: row.amount, count: 1 });
      else {
        agg.count += 1;
        if (row.amount < agg.min) agg.min = row.amount;
      }
    }
  }

  res.json({
    online: true,
    requests: requestRows.map((r) => ({
      ...r,
      myBid: myBids.get(r.id) ?? null,
      minBid: minBids.get(r.id)?.min ?? null,
      bidCount: minBids.get(r.id)?.count ?? 0,
    })),
  });
});

/** The ride this driver won, if any. */
driverRouter.get('/won-ride', requireAuth, requireRole('driver'), async (req: AuthedRequest, res) => {
  const rows = await db
    .select()
    .from(trips)
    .where(and(eq(trips.driverId, req.user!.id), eq(trips.status, 'active')))
    .orderBy(desc(trips.id))
    .limit(1);
  if (!rows.length) return res.json({ trip: null });
  res.json({ trip: rows[0] });
});

/** Complete the ride. */
driverRouter.post('/complete-trip', requireAuth, requireRole('driver'), async (req: AuthedRequest, res) => {
  const rows = await db
    .select()
    .from(trips)
    .where(and(eq(trips.driverId, req.user!.id), eq(trips.status, 'active')))
    .orderBy(desc(trips.id))
    .limit(1);
  const trip = rows[0];
  if (!trip) return res.status(400).json({ error: 'You have no active ride.' });

  await db
    .update(trips)
    .set({ status: 'completed', completedAt: new Date() })
    .where(eq(trips.id, trip.id));
  await db
    .update(users)
    .set({ tripsDone: 1 })
    .where(eq(users.id, trip.driverId));

  events.emit('trip:completed', { tripId: trip.id, customerId: trip.customerId, driverId: trip.driverId });

  res.json({ ok: true, tripId: trip.id });
});

/** Subscription history. */
driverRouter.get('/subscriptions', requireAuth, requireRole('driver'), async (req: AuthedRequest, res) => {
  const rows = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.driverId, req.user!.id))
    .orderBy(desc(subscriptions.id));
  res.json({ subscriptions: rows });
});

