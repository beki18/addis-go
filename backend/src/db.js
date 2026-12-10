import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_PATH = process.env.ADDISGO_DB || path.join(__dirname, '..', 'data', 'addisgo.db');

export const db = new DatabaseSync(DB_PATH);

db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  role TEXT NOT NULL CHECK (role IN ('customer','driver','admin')),
  phone TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL DEFAULT '',
  password_hash TEXT,            -- admins only
  fayda TEXT,                   -- 12-digit national ID
  fayda_verified INTEGER NOT NULL DEFAULT 0,
  rating REAL NOT NULL DEFAULT 5.0,
  trips_done INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS drivers (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  license_no TEXT NOT NULL,
  license_photo TEXT,           -- stored file path
  plate TEXT NOT NULL,
  car_model TEXT NOT NULL DEFAULT '',
  car_color TEXT NOT NULL DEFAULT '',
  category TEXT,                -- car_categories.key this driver serves
  photos TEXT NOT NULL DEFAULT '[]',   -- JSON array of file paths
  video TEXT,
  ai_result TEXT,               -- JSON: model/color/confidence/plateMatch/status
  verified INTEGER NOT NULL DEFAULT 0, -- admin approval
  rejected INTEGER NOT NULL DEFAULT 0,
  online INTEGER NOT NULL DEFAULT 0,
  lat REAL, lng REAL
);

CREATE TABLE IF NOT EXISTS subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  driver_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  months INTEGER NOT NULL CHECK (months IN (1,3,6)),
  amount_birr REAL NOT NULL,
  method TEXT NOT NULL DEFAULT 'telebirr',   -- telebirr | cbeb | cash | bank
  receipt TEXT,
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS locations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  lat REAL NOT NULL, lng REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS ride_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES users(id),
  category TEXT,                -- car_categories.key the customer chose
  from_name TEXT NOT NULL, from_lat REAL NOT NULL, from_lng REAL NOT NULL,
  to_name TEXT NOT NULL, to_lat REAL NOT NULL, to_lng REAL NOT NULL,
  km REAL NOT NULL,
  estimate REAL NOT NULL,
  offer REAL NOT NULL,
  payment_method TEXT NOT NULL DEFAULT 'cash',
  status TEXT NOT NULL DEFAULT 'searching' CHECK (status IN ('searching','matched','cancelled')),
  pin TEXT NOT NULL,
  geofence_km REAL,
  no_drivers INTEGER NOT NULL DEFAULT 0,
  dispatched_by_admin INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  matched_at TEXT
);

CREATE TABLE IF NOT EXISTS bids (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id INTEGER NOT NULL REFERENCES ride_requests(id) ON DELETE CASCADE,
  driver_id INTEGER NOT NULL REFERENCES users(id),
  amount REAL NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS trips (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id INTEGER NOT NULL REFERENCES ride_requests(id),
  driver_id INTEGER NOT NULL REFERENCES users(id),
  customer_id INTEGER NOT NULL REFERENCES users(id),
  fare REAL NOT NULL,
  payment_method TEXT NOT NULL DEFAULT 'cash',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','completed','cancelled','disputed')),
  rating_by_customer INTEGER,
  rating_by_driver INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT,
  driver_lat REAL, driver_lng REAL,   -- live position while active
  assigned_by_admin INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT
);

/* route options cached per request (traffic-aware alternatives) */
CREATE TABLE IF NOT EXISTS route_options (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id INTEGER NOT NULL REFERENCES ride_requests(id) ON DELETE CASCADE,
  label TEXT NOT NULL,               -- e.g. "Ring Road via Urael"
  km REAL NOT NULL,
  minutes REAL NOT NULL,
  congestion REAL NOT NULL,           -- 0..1 (OSRM weight vs free-flow)
  polyline TEXT,                      -- JSON [[lat,lng],...]
  recommended INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS tickets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved')),
  reply TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  replied_at TEXT
);

CREATE TABLE IF NOT EXISTS otp_codes (
  phone TEXT NOT NULL,
  code TEXT NOT NULL,
  purpose TEXT NOT NULL DEFAULT 'register',
  expires_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (phone, purpose)
);

CREATE TABLE IF NOT EXISTS plans (
  months INTEGER PRIMARY KEY CHECK (months IN (1,3,6)),
  price_birr REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

/* car categories: the customer picks one; the fare engine prices per category */
CREATE TABLE IF NOT EXISTS car_categories (
  key TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  base REAL NOT NULL,            -- pick-up charge, ETB
  per_km REAL NOT NULL,          -- ETB per km
  min_fare REAL NOT NULL,        -- floor regardless of factors
  seats INTEGER NOT NULL DEFAULT 4,
  icon TEXT NOT NULL DEFAULT '🚕',
  description TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0
);

INSERT OR IGNORE INTO plans (months, price_birr) VALUES (1,300),(3,750),(6,1350);
INSERT OR IGNORE INTO settings (key, value) VALUES
  ('estimate_base','130'),('estimate_per_km','72'),('currency','ETB'),('traffic_peak_factor','1.4'),
  ('geofence_km','5'),
  ('peak_multiplier','1.25'),('night_multiplier','1.15'),
  ('congestion_weight','0.3'),('demand_cap','1.3');
INSERT OR IGNORE INTO car_categories (key, name, base, per_km, min_fare, seats, icon, description, active, sort) VALUES
  ('feres',   'Feres — Classic Taxi',   80,  42, 150, 3, '🚖', 'The blue & white Addis classic. Front-seat share, cash talk, the real city rhythm.', 1, 1),
  ('basic',   'Basic',                  100, 55, 180, 4, '🚗', 'Older sedans, no frills. Clean, safe, gets you there for less.',                    1, 2),
  ('economy', 'Economy',                130, 68, 240, 4, '🚙', 'Hatchbacks & small sedans — everyday errands at everyday prices.',                   1, 3),
  ('comfort', 'Comfort',               170, 92, 340, 4, '🚘', 'A/C sedan, polite driver, space for your shopping. The easy choice.',                1, 4),
  ('luxury',  'Luxury',                320, 165, 800, 4, '🚝', 'Premium ride for weddings, meetings & airport runs. Arrive properly.',               1, 5);
`);

/* migration: geofence columns on ride_requests (existing DBs) */
try {
  db.exec(`ALTER TABLE ride_requests ADD COLUMN geofence_km REAL`);
} catch {}
try {
  db.exec(`ALTER TABLE ride_requests ADD COLUMN no_drivers INTEGER NOT NULL DEFAULT 0`);
} catch {}
try {
  db.exec(`ALTER TABLE ride_requests ADD COLUMN dispatched_by_admin INTEGER NOT NULL DEFAULT 0`);
} catch {}
try {
  db.exec(`ALTER TABLE ride_requests ADD COLUMN category TEXT`);
} catch {}
try {
  db.exec(`ALTER TABLE drivers ADD COLUMN category TEXT`);
} catch {}
try {
  db.exec(`ALTER TABLE trips ADD COLUMN assigned_by_admin INTEGER NOT NULL DEFAULT 0`);
} catch {}

/* hot-path indexes (guarded — no-ops if they already exist) */
try {
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_requests_status ON ride_requests(status, created_at);
    CREATE INDEX IF NOT EXISTS idx_requests_customer ON ride_requests(customer_id, status);
    CREATE INDEX IF NOT EXISTS idx_bids_request ON bids(request_id, amount);
    CREATE INDEX IF NOT EXISTS idx_bids_driver ON bids(driver_id);
    CREATE INDEX IF NOT EXISTS idx_trips_customer ON trips(customer_id, status);
    CREATE INDEX IF NOT EXISTS idx_trips_driver ON trips(driver_id, status);
    CREATE INDEX IF NOT EXISTS idx_drivers_online ON drivers(online, verified);
    CREATE INDEX IF NOT EXISTS idx_subs_driver ON subscriptions(driver_id, expires_at);
    CREATE INDEX IF NOT EXISTS idx_tickets_status ON tickets(status);
  `);
} catch (e) { console.error('index migration:', e.message); }

/* seed admin (phone 900000, password 'admin' — CHANGE IN PRODUCTION) */
import bcrypt from 'bcryptjs';
const adminExists = db.prepare('SELECT id FROM users WHERE phone=?').get('900000');
if (!adminExists) {
  const hash = bcrypt.hashSync(process.env.ADMIN_PASSWORD || 'admin', 10);
  db.prepare('INSERT INTO users (role, phone, name, password_hash) VALUES (?,?,?,?)')
    .run('admin', '900000', 'Addis Go Admin', hash);
}

/* seed locations: kept as search fallback / popular shortcuts */
const locCount = db.prepare('SELECT COUNT(*) c FROM locations').get();
if (!locCount.c) {
  const seed = [
    ['Bole Medhanialem', 9.006, 38.792], ['Megenagna', 9.019, 38.8245],
    ['Piassa', 9.035, 38.7495], ['Kazanchis', 9.017, 38.7635],
    ['Merkato', 9.033, 38.7365], ['Meskel Square', 9.010, 38.758],
    ['Gerji', 9.028, 38.797], ['CMC', 9.014, 38.830],
    ['Ayat', 9.022, 38.852], ['Saris', 8.9915, 38.748],
    ['Kality', 8.990, 38.7825], ['Shiro Meda', 9.046, 38.7625],
    ['Lideta', 9.019, 38.7475], ['Summit', 9.028, 38.815],
    ['Addis Stadium', 9.020, 38.7585], ['Gullele', 9.048, 38.7425],
    /* locally-known places weakly covered by OSM — admin can add more */
    ['Noah Green Park (Yeka)', 9.033, 38.804], ['Edna Mall Addis', 9.0095, 38.7905],
    ['Matti Multiplex (Bole)', 9.0095, 38.7756],
  ];
  const ins = db.prepare('INSERT INTO locations (name, lat, lng) VALUES (?,?,?)');
  for (const [n, lat, lng] of seed) ins.run(n, lat, lng);
}

export const q = {
  userByPhone: db.prepare('SELECT * FROM users WHERE phone=? AND active=1'),
  userById: db.prepare('SELECT * FROM users WHERE id=?'),
  driverProfile: db.prepare('SELECT * FROM drivers WHERE user_id=?'),
  plans: db.prepare('SELECT * FROM plans ORDER BY months'),
  plan: db.prepare('SELECT * FROM plans WHERE months=?'),
  setting: db.prepare('SELECT value FROM settings WHERE key=?'),
  setSetting: db.prepare('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value'),
  locById: db.prepare('SELECT * FROM locations WHERE id=?'),
  locs: db.prepare('SELECT * FROM locations ORDER BY name'),
  categories: db.prepare('SELECT * FROM car_categories WHERE active=1 ORDER BY sort'),
  category: db.prepare('SELECT * FROM car_categories WHERE key=?'),
};
