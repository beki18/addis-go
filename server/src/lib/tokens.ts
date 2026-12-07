import jwt from 'jsonwebtoken';
import type { Response } from 'express';
import { eq, and, isNull } from 'drizzle-orm';
import { db } from '../db/index.js';
import { refreshTokens, users } from '../db/schema.js';
import { env, isProd } from '../env.js';
import { randomToken, sha256 } from '../lib/crypto.js';

export interface AccessPayload {
  uid: number;
  role: 'customer' | 'driver' | 'admin';
}

export function signAccessToken(payload: AccessPayload): string {
  return jwt.sign(payload, env.JWT_SECRET, { expiresIn: env.ACCESS_TOKEN_TTL } as jwt.SignOptions);
}

export function verifyAccessToken(token: string): AccessPayload {
  return jwt.verify(token, env.JWT_SECRET) as AccessPayload;
}

export async function issueRefreshToken(
  userId: number,
  userAgent?: string,
): Promise<{ token: string; expiresAt: Date }> {
  const token = randomToken();
  const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 86400_000);
  await db.insert(refreshTokens).values({
    userId,
    tokenHash: sha256(token),
    userAgent: userAgent ?? null,
    expiresAt,
  });
  return { token, expiresAt };
}

/** Rotating refresh: the presented token is revoked and a new one issued. */
export async function rotateRefreshToken(
  presented: string,
  userAgent?: string,
): Promise<{ userId: number; token: string; expiresAt: Date } | null> {
  const rows = await db
    .select()
    .from(refreshTokens)
    .where(
      and(
        eq(refreshTokens.tokenHash, sha256(presented)),
        isNull(refreshTokens.revokedAt),
      ),
    )
    .limit(1);

  const record = rows[0];
  if (!record) return null;
  if (record.expiresAt.getTime() < Date.now()) return null;

  await db
    .update(refreshTokens)
    .set({ revokedAt: new Date() })
    .where(eq(refreshTokens.id, record.id));

  const next = await issueRefreshToken(record.userId, userAgent);
  return { userId: record.userId, ...next };
}

export async function revokeRefreshToken(presented: string): Promise<void> {
  await db
    .update(refreshTokens)
    .set({ revokedAt: new Date() })
    .where(eq(refreshTokens.tokenHash, sha256(presented)));
}

/** Revoke every live refresh token for a user (logout everywhere, or on ban). */
export async function revokeAllRefreshTokens(userId: number): Promise<void> {
  await db
    .update(refreshTokens)
    .set({ revokedAt: new Date() })
    .where(and(eq(refreshTokens.userId, userId), isNull(refreshTokens.revokedAt)));
}

export function setAuthCookies(res: Response, accessToken: string, refreshToken: string, expiresAt: Date) {
  const secure = isProd;
  res.cookie('ag_refresh', refreshToken, {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: '/api/auth',
    expires: expiresAt,
  });
  void accessToken;
}

export function clearAuthCookies(res: Response) {
  res.clearCookie('ag_refresh', { path: '/api/auth' });
}

export async function loadUser(userId: number) {
  const rows = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  return rows[0] ?? null;
}
