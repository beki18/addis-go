import { eq } from 'drizzle-orm';
import { db } from '../db/index.js';
import { settings } from '../db/schema.js';

const DEFAULTS = {
  estimate_base: '130',
  estimate_per_km: '72',
  currency: 'ETB',
  min_offer_birr: '50',
} as const;

export type SettingKey = keyof typeof DEFAULTS;

let cache: Record<string, string> = { ...DEFAULTS };
let loaded = false;

/** Load settings into memory so pricing reads are instant on hot paths. */
export async function loadSettings(): Promise<Record<string, string>> {
  const rows = await db.select().from(settings);
  cache = { ...DEFAULTS };
  for (const row of rows) cache[row.key] = row.value;
  loaded = true;
  return cache;
}

export function cachedSetting(key: SettingKey): string {
  if (!loaded) void loadSettings();
  return cache[key] ?? DEFAULTS[key];
}

export async function getSetting(key: SettingKey): Promise<string> {
  const rows = await db.select().from(settings).where(eq(settings.key, key)).limit(1);
  return rows[0]?.value ?? DEFAULTS[key];
}

export async function setSetting(key: string, value: string): Promise<void> {
  await db
    .insert(settings)
    .values({ key, value })
    .onConflictDoUpdate({ target: settings.key, set: { value } });
  cache[key] = value;
}

export async function allSettings(): Promise<Record<string, string>> {
  return loadSettings();
}
