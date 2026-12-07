import { q, db } from './db.js';
import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';

const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';
const OTP_TTL_MIN = 5;
const MAX_ATTEMPTS = 5;

/* ---------- SMS abstraction ----------
   In production plug a real gateway (Ethio Telecom / Twilio / Africa's Talking):
   export async function sendSMS(phone, text) { ...gateway HTTP call... }   */
export async function sendSMS(phone, text) {
  if (process.env.SMS_GATEWAY === 'none') return { simulated: true };
  // DEV: log only. PRODUCTION: replace with gateway call.
  console.log(`[SMS] to ${phone}: ${text}`);
  return { simulated: !process.env.SMS_GATEWAY };
}

export function issueOtp(phone, purpose = 'register') {
  const code = String(crypto.randomInt(1000, 10000));
  db.prepare('DELETE FROM otp_codes WHERE phone=? AND purpose=?').run(phone, purpose);
  db.prepare(`INSERT INTO otp_codes (phone, code, purpose, expires_at)
              VALUES (?,?,?, datetime('now','+${OTP_TTL_MIN} minutes'))`)
    .run(phone, code, purpose);
  return code;
}

export function checkOtp(phone, code, purpose = 'register') {
  const row = db.prepare('SELECT * FROM otp_codes WHERE phone=? AND purpose=?').get(phone, purpose);
  if (!row) return { ok: false, msg: 'no code sent, request again' };
  if (new Date(row.expires_at + 'Z') < new Date()) {
    db.prepare('DELETE FROM otp_codes WHERE phone=? AND purpose=?').run(phone, purpose);
    return { ok: false, msg: 'code expired' };
  }
  if (row.attempts >= MAX_ATTEMPTS) {
    db.prepare('DELETE FROM otp_codes WHERE phone=? AND purpose=?').run(phone, purpose);
    return { ok: false, msg: 'too many attempts, request a new code' };
  }
  if (row.code !== String(code)) {
    db.prepare('UPDATE otp_codes SET attempts=attempts+1 WHERE phone=? AND purpose=?').run(phone, purpose);
    return { ok: false, msg: 'wrong code' };
  }
  db.prepare('DELETE FROM otp_codes WHERE phone=? AND purpose=?').run(phone, purpose);
  return { ok: true };
}

/* ---------- JWT ---------- */
export function tokenFor(user) {
  return jwt.sign(
    { uid: user.id, role: user.role, phone: user.phone },
    JWT_SECRET,
    { expiresIn: '30d' }
  );
}

export function authMiddleware(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'login required' });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    const u = q.userById.get(req.user.uid);
    if (!u || !u.active) return res.status(401).json({ error: 'account disabled' });
    req.user.row = u;
    next();
  } catch {
    return res.status(401).json({ error: 'invalid token' });
  }
}

export function role(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) return res.status(403).json({ error: 'forbidden' });
    next();
  };
}
