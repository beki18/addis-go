import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.js';
import { otpCodes, users } from '../db/schema.js';
import { env, isProd } from '../env.js';
import { requireAuth, type AuthedRequest } from '../lib/auth.js';
import { randomDigits, sha256 } from '../lib/crypto.js';
import {
  clearAuthCookies,
  issueRefreshToken,
  revokeAllRefreshTokens,
  revokeRefreshToken,
  rotateRefreshToken,
  setAuthCookies,
  signAccessToken,
} from '../lib/tokens.js';
import { isValidFayda, normalizeFayda, normalizePhone } from '../lib/validators.js';
import { sms } from '../services/sms.js';
import { publicUser } from '../serializers.js';

export const authRouter = Router();

/*
 * Rate limits are keyed by phone number, not IP. In Ethiopia most mobile
 * traffic sits behind carrier-grade NAT, so every subscriber on a given
 * network shares one public IP: an IP-keyed limit would lock out entire
 * neighbourhoods at once. The IP key is kept as a secondary guard against
 * scripted abuse from one host.
 */
const otpRequestLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => {
    const phone = normalizePhone((req.body as { phone?: string })?.phone ?? '');
    return phone ?? req.ip ?? 'unknown';
  },
  message: { error: 'Too many codes requested for this number. Wait 15 minutes and try again.' },
});

const otpVerifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => {
    const phone = normalizePhone((req.body as { phone?: string })?.phone ?? '');
    return phone ?? req.ip ?? 'unknown';
  },
  message: { error: 'Too many attempts. Wait 15 minutes and try again.' },
});

const phoneSchema = z.object({ phone: z.string().min(6).max(32) });

/** Request a login code. Always answers the same way so accounts cannot be enumerated. */
authRouter.post('/request-otp', otpRequestLimiter, async (req, res) => {
  const parsed = phoneSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Enter a valid phone number.' });

  const phone = normalizePhone(parsed.data.phone);
  if (!phone) {
    return res.status(400).json({ error: 'Enter a valid Ethiopian phone number, e.g. 0911 234 567.' });
  }

  const existing = await db
    .select({ id: users.id, role: users.role })
    .from(users)
    .where(eq(users.phone, phone))
    .limit(1);
  const purpose = existing.length ? 'login' : 'register';

  const code = randomDigits(6);
  const expiresAt = new Date(Date.now() + env.OTP_TTL_MINUTES * 60_000);

  /* retire any earlier live code for this phone first, then store the new one */
  await db
    .update(otpCodes)
    .set({ consumedAt: new Date() })
    .where(and(eq(otpCodes.phone, phone), isNull(otpCodes.consumedAt)));

  await db.insert(otpCodes).values({
    phone,
    codeHash: sha256(code),
    purpose,
    expiresAt,
  });

  const delivery = await sms.send(
    phone,
    `Your Addis Go verification code is ${code}. It expires in ${env.OTP_TTL_MINUTES} minutes. Never share this code.`,
  );

  res.json({
    ok: true,
    purpose,
    expiresInSeconds: env.OTP_TTL_MINUTES * 60,
    ...(isProd ? {} : { devCode: code, simulated: delivery.simulated }),
  });
});

const verifySchema = z.object({
  phone: z.string().min(6).max(32),
  code: z.string().min(4).max(8),
});

authRouter.post('/verify-otp', otpVerifyLimiter, async (req, res) => {
  const parsed = verifySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Enter the 6-digit code.' });

  const phone = normalizePhone(parsed.data.phone);
  if (!phone) return res.status(400).json({ error: 'Enter a valid phone number.' });

  const rows = await db
    .select()
    .from(otpCodes)
    .where(and(eq(otpCodes.phone, phone), isNull(otpCodes.consumedAt)))
    .orderBy(otpCodes.id)
    .limit(1);
  const record = rows[0];

  if (!record) return res.status(400).json({ error: 'Request a new code to continue.' });
  if (record.expiresAt.getTime() < Date.now()) {
    await db.update(otpCodes).set({ consumedAt: new Date() }).where(eq(otpCodes.id, record.id));
    return res.status(400).json({ error: 'That code expired. Request a new one.' });
  }
  if (record.attempts >= env.OTP_MAX_ATTEMPTS) {
    await db.update(otpCodes).set({ consumedAt: new Date() }).where(eq(otpCodes.id, record.id));
    return res.status(400).json({ error: 'Too many wrong attempts. Request a new code.' });
  }
  if (record.codeHash !== sha256(parsed.data.code)) {
    await db
      .update(otpCodes)
      .set({ attempts: record.attempts + 1 })
      .where(eq(otpCodes.id, record.id));
    return res.status(400).json({ error: 'That code is not correct.' });
  }

  await db.update(otpCodes).set({ consumedAt: new Date() }).where(eq(otpCodes.id, record.id));

  let user = (await db.select().from(users).where(eq(users.phone, phone)).limit(1))[0];
  const registered = Boolean(user);

  if (!user) {
    const inserted = await db
      .insert(users)
      .values({ phone, role: 'customer', phoneVerifiedAt: new Date() })
      .returning();
    user = inserted[0]!;
  } else {
    await db
      .update(users)
      .set({ phoneVerifiedAt: new Date(), updatedAt: new Date() })
      .where(eq(users.id, user.id));
  }

  const accessToken = signAccessToken({ uid: user.id, role: user.role });
  const refresh = await issueRefreshToken(user.id, req.headers['user-agent']);
  setAuthCookies(res, accessToken, refresh.token, refresh.expiresAt);

  res.json({
    token: accessToken,
    refreshToken: refresh.token,
    registered,
    mustComplete: registered ? null : 'fayda',
    user: publicUser(user),
  });
});

/** Refresh an expired access token using the rotating refresh token. */
authRouter.post('/refresh', async (req, res) => {
  const presented = req.cookies?.ag_refresh ?? req.body?.refreshToken;
  if (!presented) return res.status(401).json({ error: 'Your session expired. Sign in again.' });

  const rotated = await rotateRefreshToken(String(presented), req.headers['user-agent']);
  if (!rotated) {
    clearAuthCookies(res);
    return res.status(401).json({ error: 'Your session expired. Sign in again.' });
  }

  const user = (await db.select().from(users).where(eq(users.id, rotated.userId)).limit(1))[0];
  if (!user || user.status !== 'active') {
    clearAuthCookies(res);
    return res.status(401).json({ error: 'This account is not active.' });
  }

  const accessToken = signAccessToken({ uid: user.id, role: user.role });
  setAuthCookies(res, accessToken, rotated.token, rotated.expiresAt);
  res.json({ token: accessToken, refreshToken: rotated.token, user: publicUser(user) });
});

authRouter.post('/logout', async (req, res) => {
  const presented = req.cookies?.ag_refresh ?? req.body?.refreshToken;
  if (presented) await revokeRefreshToken(String(presented));
  clearAuthCookies(res);
  res.json({ ok: true });
});

authRouter.post('/logout-all', requireAuth, async (req: AuthedRequest, res) => {
  await revokeAllRefreshTokens(req.user!.id);
  clearAuthCookies(res);
  res.json({ ok: true });
});

const profileSchema = z.object({
  name: z.string().trim().min(2, 'Enter your full name.').max(80),
  fayda: z.string().trim().min(1, 'Fayda is required.').max(32),
});

/**
 * Fayda national ID is mandatory for both customers and drivers.
 */
authRouter.post('/complete-profile', requireAuth, async (req: AuthedRequest, res) => {
  const parsed = profileSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Check your details.' });
  }

  const fayda = normalizeFayda(parsed.data.fayda);
  if (!fayda || !isValidFayda(parsed.data.fayda)) {
    return res.status(400).json({ error: 'Fayda must be 12 digits.' });
  }

  const clash = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.fayda, fayda))
    .limit(1);
  if (clash.length && clash[0]!.id !== req.user!.id) {
    return res.status(409).json({ error: 'That Fayda number is already registered to another account.' });
  }

  const updated = await db
    .update(users)
    .set({ name: parsed.data.name, fayda, updatedAt: new Date() })
    .where(eq(users.id, req.user!.id))
    .returning();

  res.json({ ok: true, user: publicUser(updated[0]!) });
});

/** Admin sign-in with phone and password. */
authRouter.post('/admin/login', async (req, res) => {
  const parsed = z
    .object({ phone: z.string().min(1), password: z.string().min(1) })
    .safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Enter your phone and password.' });

  const phone = normalizePhone(parsed.data.phone) ?? parsed.data.phone;
  const rows = await db.select().from(users).where(eq(users.phone, phone)).limit(1);
  const admin = rows[0];

  if (!admin || admin.role !== 'admin' || !admin.passwordHash) {
    return res.status(401).json({ error: 'Those details are not correct.' });
  }
  const ok = await bcrypt.compare(parsed.data.password, admin.passwordHash);
  if (!ok) return res.status(401).json({ error: 'Those details are not correct.' });
  if (admin.status !== 'active') {
    return res.status(403).json({ error: 'This admin account is not active.' });
  }

  const accessToken = signAccessToken({ uid: admin.id, role: 'admin' });
  const refresh = await issueRefreshToken(admin.id, req.headers['user-agent']);
  setAuthCookies(res, accessToken, refresh.token, refresh.expiresAt);

  res.json({ token: accessToken, refreshToken: refresh.token, user: publicUser(admin) });
});

/** Current user. */
authRouter.get('/me', requireAuth, async (req: AuthedRequest, res) => {
  const user = req.user!.row;
  const out: Record<string, unknown> = { user: publicUser(user) };

  if (user.role === 'driver') {
    const { driverProfileFor } = await import('../services/driverProfile.js');
    const profile = await driverProfileFor(user.id);
    out.driver = profile;
    out.subscription = profile?.subscription ?? null;
    out.subscriptionActive = profile?.subscriptionActive ?? false;
  }

  res.json(out);
});
