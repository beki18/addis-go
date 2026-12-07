import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env, isProd } from './env.js';
import { authRouter } from './routes/auth.js';
import { driverRouter } from './routes/driver.js';
import { ridesRouter } from './routes/rides.js';
import { subscriptionRouter } from './routes/subscriptions.js';
import { supportRouter } from './routes/support.js';
import { adminRouter } from './routes/admin.js';
import { initWs, expireStaleRequests } from './lib/ws.js';
import { storage } from './services/storage.js';
import { seed } from './db/seed.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();

app.set('trust proxy', 1);

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: false,
  }),
);

app.use(
  cors({
    origin: env.CORS_ORIGIN === '*' ? true : env.CORS_ORIGIN.split(',').map((s) => s.trim()),
    credentials: true,
  }),
);

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
app.use(cookieParser());

app.use(
  '/api',
  rateLimit({
    windowMs: 60_000,
    limit: 300,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: 'Too many requests. Slow down a moment.' },
  }),
);

app.get('/api/health', (_req, res) =>
  res.json({ ok: true, name: 'addis-go-server', version: '2.0.0', time: new Date().toISOString() }),
);

app.use('/api/auth', authRouter);
app.use('/api/driver', driverRouter);
app.use('/api', ridesRouter);
app.use('/api/subscriptions', subscriptionRouter);
app.use('/api/support', supportRouter);
app.use('/api/admin', adminRouter);

/**
 * Stored files are served only to signed-in admins and to the owner, through
 * an explicit route. Nothing is exposed as a public static directory.
 */
app.get('/files/*splat', async (req, res) => {
  const auth = req.headers.authorization;
  if (!auth?.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Sign in to view this file.' });
  }

  const { verifyAccessToken } = await import('./lib/tokens.js');
  let payload;
  try {
    payload = verifyAccessToken(auth.slice(7));
  } catch {
    return res.status(401).json({ error: 'Your session expired.' });
  }

  const key = Array.isArray(req.params.splat)
    ? req.params.splat.join('/')
    : String(req.params.splat ?? '');
  if (!key) return res.status(400).json({ error: 'No file requested.' });

  /* an admin can see anything; a driver can only see their own */
  if (payload.role !== 'admin') {
    const { db } = await import('./db/index.js');
    const { driverDocuments } = await import('./db/schema.js');
    const { eq } = await import('drizzle-orm');
    const rows = await db
      .select({ driverId: driverDocuments.driverId })
      .from(driverDocuments)
      .where(eq(driverDocuments.storageKey, key))
      .limit(1);
    if (!rows.length || rows[0]!.driverId !== payload.uid) {
      return res.status(403).json({ error: 'You cannot view this file.' });
    }
  }

  try {
    const body = await storage.get(key);
    res.setHeader('content-type', guessMime(key));
    res.setHeader('cache-control', 'private, max-age=300');
    res.send(body);
  } catch {
    res.status(404).json({ error: 'File not found.' });
  }
});

function guessMime(key: string): string {
  const ext = key.split('.').pop()?.toLowerCase() ?? '';
  const map: Record<string, string> = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    heic: 'image/heic',
    mp4: 'video/mp4',
    mov: 'video/quicktime',
    pdf: 'application/pdf',
  };
  return map[ext] ?? 'application/octet-stream';
}

/* admin panel static build */
const adminDist = path.join(__dirname, '..', '..', 'admin', 'out');
app.use(express.static(adminDist, { index: false }));
app.get(/^\/(?!api|files).*/, (_req, res) => {
  res.sendFile(path.join(adminDist, 'index.html'), (err) => {
    if (err) res.status(404).send('Admin panel is not built yet.');
  });
});

app.use((_req, res) => res.status(404).json({ error: 'Not found.' }));

app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('Unhandled error:', err);
  if (isProd) return res.status(500).json({ error: 'Something went wrong. Please try again.' });
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
});

const PORT = env.PORT;
const server = app.listen(PORT, async () => {
  console.log(`Addis Go API on :${PORT}`);
  try {
    await seed();
  } catch (err) {
    console.error('Seed failed:', err);
  }
});

initWs(server, '/ws');

/* expire stale ride requests every minute */
const sweeper = setInterval(() => {
  expireStaleRequests().catch((err) => console.error('sweep failed', err));
}, 60_000);

async function shutdown() {
  clearInterval(sweeper);
  server.close();
  const { client } = await import('./db/index.js');
  await client.end();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

export { app, server };
