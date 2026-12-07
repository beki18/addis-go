import type { NextFunction, Request, Response } from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.js';
import { users } from '../db/schema.js';
import { verifyAccessToken } from './tokens.js';

export interface AuthedRequest extends Request {
  user?: {
    id: number;
    role: 'customer' | 'driver' | 'admin';
    phone: string;
    name: string;
    fayda: string | null;
    status: 'active' | 'suspended' | 'disabled';
    row: typeof users.$inferSelect;
  };
}

export async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) {
    return res.status(401).json({ error: 'Sign in to continue.' });
  }

  let payload;
  try {
    payload = verifyAccessToken(token);
  } catch {
    return res.status(401).json({ error: 'Your session expired. Sign in again.' });
  }

  const rows = await db.select().from(users).where(eq(users.id, payload.uid)).limit(1);
  const user = rows[0];
  if (!user) return res.status(401).json({ error: 'Account not found.' });
  if (user.status !== 'active') {
    return res.status(403).json({ error: 'This account is not active. Contact support.' });
  }

  req.user = {
    id: user.id,
    role: user.role,
    phone: user.phone,
    name: user.name,
    fayda: user.fayda,
    status: user.status,
    row: user,
  };
  next();
}

export function requireRole(...roles: Array<'customer' | 'driver' | 'admin'>) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (!req.user) return res.status(401).json({ error: 'Sign in to continue.' });
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'You do not have access to this action.' });
    }
    next();
  };
}
