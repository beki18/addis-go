import { Router } from 'express';
import multer from 'multer';
import { desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.js';
import { driverDocuments, payments, plans, subscriptions } from '../db/schema.js';
import { requireAuth, requireRole, type AuthedRequest } from '../lib/auth.js';
import { paramInt } from '../lib/http.js';
import { addMonths } from '../lib/crypto.js';
import { driverProfileFor } from '../services/driverProfile.js';
import { payment } from '../services/payments.js';
import { buildKey, storage } from '../services/storage.js';

export const subscriptionRouter = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: 2 },
  fileFilter: (_req, file, cb) => cb(null, file.mimetype.startsWith('image/')),
});

subscriptionRouter.get('/plans', async (_req, res) => {
  const rows = await db.select().from(plans).where(eq(plans.active, true)).orderBy(plans.months);
  res.json({
    plans: rows.map((p) => ({
      months: p.months,
      priceBirr: p.priceBirr,
      label: p.label ?? `${p.months} month${p.months > 1 ? 's' : ''}`,
      perMonthBirr: Math.round(p.priceBirr / p.months),
    })),
  });
});

const subscribeSchema = z.object({
  months: z.union([z.literal(1), z.literal(3), z.literal(6)]),
  method: z.enum(['telebirr', 'cbe_birr', 'cash', 'bank']).default('telebirr'),
  reference: z.string().trim().max(80).optional(),
});

/**
 * Step 1 of the subscription flow: the driver chooses a plan and a payment
 * method. We create a PENDING subscription plus a PENDING payment and return
 * the instructions. The subscription does NOT become active yet.
 */
subscriptionRouter.post('/subscribe', requireAuth, requireRole('driver'), async (req: AuthedRequest, res) => {
  const parsed = subscribeSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Choose a 1, 3 or 6 month plan and a payment method.' });
  }

  const planRows = await db.select().from(plans).where(eq(plans.months, parsed.data.months)).limit(1);
  const plan = planRows[0];
  if (!plan || !plan.active) return res.status(400).json({ error: 'That plan is not available.' });

  const profile = await driverProfileFor(req.user!.id);
  if (!profile) return res.status(400).json({ error: 'Complete your driver registration first.' });
  if (profile.verification === 'rejected') {
    return res.status(403).json({ error: 'Your driver application was rejected. Fix the documents first.' });
  }

  const intent = await payment.createIntent({
    driverId: req.user!.id,
    amountBirr: plan.priceBirr,
    method: parsed.data.method,
    months: plan.months,
  });

  const [subscription] = await db
    .insert(subscriptions)
    .values({
      driverId: req.user!.id,
      months: plan.months,
      amountBirr: plan.priceBirr,
      status: 'pending_payment',
      method: parsed.data.method,
    })
    .returning();

  const [paymentRow] = await db
    .insert(payments)
    .values({
      driverId: req.user!.id,
      subscriptionId: subscription!.id,
      provider: intent.provider,
      method: parsed.data.method,
      amountBirr: plan.priceBirr,
      reference: parsed.data.reference ?? intent.reference,
    })
    .returning();

  res.json({
    ok: true,
    subscriptionId: subscription!.id,
    paymentId: paymentRow!.id,
    amountBirr: plan.priceBirr,
    months: plan.months,
    reference: paymentRow!.reference,
    instructions: intent.instructions,
    status: 'pending_payment',
    message: 'Pay and upload your receipt. An admin confirms it, usually within a few hours.',
  });
});

/**
 * Step 2: the driver uploads the payment receipt and the transaction reference.
 * The payment stays pending until an admin approves it.
 */
subscriptionRouter.post(
  '/subscribe/:paymentId/receipt',
  requireAuth,
  requireRole('driver'),
  upload.single('receipt'),
  async (req: AuthedRequest, res) => {
    const paymentId = paramInt(req.params.paymentId, 'paymentId');
    if (!paymentId) return res.status(400).json({ error: 'Invalid payment id.' });
    const rows = await db.select().from(payments).where(eq(payments.id, paymentId)).limit(1);
    const paymentRow = rows[0];
    if (!paymentRow || paymentRow.driverId !== req.user!.id) {
      return res.status(404).json({ error: 'Payment not found.' });
    }
    if (paymentRow.status !== 'pending') {
      return res.status(400).json({ error: 'This payment was already reviewed.' });
    }

    const file = req.file;
    if (!file) {
      return res.status(400).json({ error: 'Upload a photo of your payment receipt.' });
    }

    const reference = z
      .object({ reference: z.string().trim().min(3, 'Enter the transaction reference.').max(80) })
      .safeParse(req.body);
    if (!reference.success) {
      return res.status(400).json({ error: reference.error.issues[0]?.message ?? 'Enter the reference.' });
    }

    const key = buildKey({
      scope: 'receipts',
      id: req.user!.id,
      kind: 'receipt',
      ext: file.originalname.split('.').pop() ?? 'jpg',
    });
    await storage.put(key, file.buffer, file.mimetype);

    const [doc] = await db
      .insert(driverDocuments)
      .values({
        driverId: req.user!.id,
        kind: 'receipt',
        storageKey: key,
        mimeType: file.mimetype,
        sizeBytes: file.size,
      })
      .returning();

    await db
      .update(payments)
      .set({ receiptDocId: doc!.id, reference: reference.data.reference })
      .where(eq(payments.id, paymentId));

    res.json({ ok: true, paymentId, status: 'pending', message: 'Receipt received. An admin will confirm your payment.' });
  },
);

subscriptionRouter.get('/payments', requireAuth, requireRole('driver'), async (req: AuthedRequest, res) => {
  const rows = await db
    .select()
    .from(payments)
    .where(eq(payments.driverId, req.user!.id))
    .orderBy(desc(payments.id));
  res.json({ payments: rows });
});

/** Documents the driver has uploaded, for the profile screen. */
subscriptionRouter.get('/documents', requireAuth, requireRole('driver'), async (req: AuthedRequest, res) => {
  const rows = await db
    .select()
    .from(driverDocuments)
    .where(eq(driverDocuments.driverId, req.user!.id))
    .orderBy(desc(driverDocuments.id));
  res.json({ documents: rows });
});

void inArray;
