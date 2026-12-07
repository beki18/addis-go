import { and, desc, eq, gt, or } from 'drizzle-orm';
import { db } from '../db/index.js';
import { driverProfiles, subscriptions, users } from '../db/schema.js';

export interface DriverProfileView {
  id: number;
  name: string;
  phone: string;
  rating: number;
  tripsDone: number;
  licenseNo: string;
  plate: string;
  carMake: string;
  carModel: string;
  carColor: string;
  verification: string;
  verifiedAt: Date | null;
  rejectedReason: string | null;
  online: boolean;
  lat: number | null;
  lng: number | null;
  fayda: string | null;
  subscription: {
    id: number;
    months: number;
    amountBirr: number;
    status: string;
    startsAt: Date | null;
    expiresAt: Date | null;
    createdAt: Date;
  } | null;
  subscriptionActive: boolean;
}

/** The subscription that currently grants the right to go online. */
export async function activeSubscriptionFor(driverId: number) {
  const rows = await db
    .select()
    .from(subscriptions)
    .where(
      and(
        eq(subscriptions.driverId, driverId),
        eq(subscriptions.status, 'active'),
        gt(subscriptions.expiresAt, new Date()),
      ),
    )
    .orderBy(desc(subscriptions.expiresAt))
    .limit(1);
  return rows[0] ?? null;
}

/** The most recent subscription row, whatever its status. */
export async function latestSubscriptionFor(driverId: number) {
  const rows = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.driverId, driverId))
    .orderBy(desc(subscriptions.id))
    .limit(1);
  return rows[0] ?? null;
}

export async function driverProfileFor(driverId: number): Promise<DriverProfileView | null> {
  const rows = await db
    .select({
      profile: driverProfiles,
      user: users,
    })
    .from(driverProfiles)
    .innerJoin(users, eq(users.id, driverProfiles.userId))
    .where(eq(driverProfiles.userId, driverId))
    .limit(1);

  const row = rows[0];
  if (!row) return null;

  const latest = await latestSubscriptionFor(driverId);
  const active = await activeSubscriptionFor(driverId);

  return {
    id: row.user.id,
    name: row.user.name,
    phone: row.user.phone,
    rating: Number(row.user.rating),
    tripsDone: row.user.tripsDone,
    licenseNo: row.profile.licenseNo,
    plate: row.profile.plate,
    carMake: row.profile.carMake,
    carModel: row.profile.carModel,
    carColor: row.profile.carColor,
    verification: row.profile.verification,
    verifiedAt: row.profile.verifiedAt,
    rejectedReason: row.profile.rejectedReason,
    online: row.profile.online,
    lat: row.profile.lat,
    lng: row.profile.lng,
    fayda: row.user.fayda,
    subscription: latest
      ? {
          id: latest.id,
          months: latest.months,
          amountBirr: latest.amountBirr,
          status: latest.status,
          startsAt: latest.startsAt,
          expiresAt: latest.expiresAt,
          createdAt: latest.createdAt,
        }
      : null,
    subscriptionActive: Boolean(active),
  };
}

export async function driverIsVerified(driverId: number): Promise<boolean> {
  const rows = await db
    .select({ verification: driverProfiles.verification })
    .from(driverProfiles)
    .where(eq(driverProfiles.userId, driverId))
    .limit(1);
  return rows[0]?.verification === 'approved';
}

export async function driverCanGoOnline(driverId: number): Promise<{ ok: boolean; reason?: string }> {
  const profile = await driverProfileFor(driverId);
  if (!profile) return { ok: false, reason: 'Your driver profile is not complete yet.' };
  if (profile.verification !== 'approved') {
    return { ok: false, reason: 'Your documents are still being verified.' };
  }
  if (!profile.subscriptionActive) {
    return { ok: false, reason: 'An active subscription is required to go online.' };
  }
  return { ok: true };
}

export { or };
