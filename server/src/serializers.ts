import type { users } from './db/schema.js';

export function publicUser(user: typeof users.$inferSelect) {
  return {
    id: user.id,
    phone: user.phone,
    name: user.name,
    role: user.role,
    status: user.status,
    rating: Number(user.rating),
    tripsDone: user.tripsDone,
    fayda: user.fayda,
    faydaVerified: user.faydaVerified,
    hasFayda: Boolean(user.fayda),
    createdAt: user.createdAt,
  };
}
