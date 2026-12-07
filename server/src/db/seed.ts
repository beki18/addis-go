import { eq } from 'drizzle-orm';
import bcrypt from 'bcryptjs';
import { db, client } from '../db/index.js';
import { sql } from 'drizzle-orm';
import { locations, plans, settings, users } from '../db/schema.js';
import { env } from '../env.js';
import { setSetting } from '../services/estimate.js';

const ADDIS_LOCATIONS: Array<[string, number, number]> = [
  ['Bole Medhanialem', 9.006, 38.792],
  ['Megenagna', 9.019, 38.8245],
  ['Piassa', 9.035, 38.7495],
  ['Kazanchis', 9.017, 38.7635],
  ['Merkato', 9.033, 38.7365],
  ['Meskel Square', 9.01, 38.758],
  ['Gerji', 9.028, 38.797],
  ['CMC', 9.014, 38.83],
  ['Ayat', 9.022, 38.852],
  ['Saris', 8.9915, 38.748],
  ['Kality', 8.99, 38.7825],
  ['Shiro Meda', 9.046, 38.7625],
  ['Lideta', 9.019, 38.7475],
  ['Summit', 9.028, 38.815],
  ['Addis Stadium', 9.02, 38.7585],
  ['Gullele', 9.048, 38.7425],
  ['Jan Meda', 9.042, 38.7685],
  ['Arat Kilo', 9.032, 38.7462],
  ['Lebu', 9.028, 38.7845],
  ['Theresi', 9.013, 38.79],
  ['Bole Lemi', 9.0135, 38.8055],
  ['Useless Giyorgis', 9.0125, 38.7695],
  ['Haibere Sefer', 9.0065, 38.7525],
  ['Ras Hailu', 9.0405, 38.7502],
  ['Asko', 8.9985, 38.7825],
];

export async function seed() {
  /* plans */
  const planRows = await db.select().from(plans);
  if (!planRows.length) {
    await db.insert(plans).values([
      { months: 1, priceBirr: env.PLAN_1_PRICE, label: '1 month', active: true },
      { months: 3, priceBirr: env.PLAN_3_PRICE, label: '3 months', active: true },
      { months: 6, priceBirr: env.PLAN_6_PRICE, label: '6 months', active: true },
    ]);
  }

  /* settings */
  await setSetting('estimate_base', String(env.ESTIMATE_BASE));
  await setSetting('estimate_per_km', String(env.ESTIMATE_PER_KM));
  await setSetting('currency', 'ETB');
  await setSetting('min_offer_birr', '50');
  await setSetting('operator_name', 'Addis Go');
  await setSetting('operator_phone', '+251911000000');

  /* locations */
  const existing = await db.select({ n: sql<number>`count(*)::int` }).from(locations);
  if (Number(existing[0]?.n ?? 0) === 0) {
    await db.insert(locations).values(ADDIS_LOCATIONS.map(([name, lat, lng]) => ({ name, lat, lng })));
  }

  /* admin */
  const adminRows = await db.select().from(users).where(eq(users.role, 'admin')).limit(1);
  if (!adminRows.length) {
    const hash = await bcrypt.hash(env.ADMIN_PASSWORD, 12);
    await db.insert(users).values({
      role: 'admin',
      phone: env.ADMIN_PHONE,
      name: 'Addis Go Operations',
      passwordHash: hash,
      fayda: null,
    });
    console.log(`Seeded admin account (phone ${env.ADMIN_PHONE}).`);
  }

  void settings;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  seed()
    .then(async () => {
      console.log('Seed complete.');
      await client.end();
      process.exit(0);
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
