import { randomBytes, randomInt, createHash, timingSafeEqual } from 'node:crypto';

export const now = () => new Date();

export function randomToken(bytes = 48): string {
  return randomBytes(bytes).toString('base64url');
}

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(sha256(a));
  const bb = Buffer.from(sha256(b));
  return timingSafeEqual(ba, bb);
}

/**
 * A cryptographically secure numeric code of exactly `length` digits.
 * Used for SMS one-time passwords and ride pickup PINs, so it must not
 * rely on Math.random and must never return a shorter or longer value.
 */
export function randomDigits(length: number): string {
  const min = 10 ** (length - 1);
  const max = 10 ** length;
  return String(randomInt(min, max));
}

export function addMonths(date: Date, months: number): Date {
  const d = new Date(date);
  const targetMonth = d.getMonth() + months;
  const result = new Date(d);
  result.setMonth(targetMonth);
  /* setMonth overflows (Jan 31 + 1 month -> Mar 3); clamp to end of month */
  if (result.getMonth() !== targetMonth % 12) {
    result.setDate(0);
  }
  return result;
}
