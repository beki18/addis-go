/**
 * Ethiopian mobile numbers are stored in E.164 form: +2519XXXXXXXX
 * Accepts local forms (09XXXXXXXX, 9XXXXXXXX, 2519XXXXXXXX) and normalises them.
 */
export function normalizePhone(input: string): string | null {
  const raw = String(input ?? '').trim();
  if (!raw) return null;
  const digits = raw.replace(/\D/g, '');
  if (digits.startsWith('251')) {
    if (digits.length !== 12) return null;
    return `+${digits}`;
  }
  if (digits.startsWith('0')) {
    const local = digits.slice(1);
    if (local.length !== 9) return null;
    return `+251${local}`;
  }
  if (digits.length === 9) return `+251${digits}`;
  return null;
}

export function isValidEthiopianPhone(input: string): boolean {
  return normalizePhone(input) !== null;
}

/** Fayda national ID: 12 digits, in the format AA-1234567-8 style often written with dashes. */
export function normalizeFayda(input: string): string | null {
  const digits = String(input ?? '').replace(/\D/g, '');
  if (digits.length !== 12) return null;
  return digits;
}

export function isValidFayda(input: string): boolean {
  return normalizeFayda(input) !== null;
}

/**
 * Ethiopian vehicle registration plates.
 * Older private format: two letters + 5 digits, e.g. "AA 12345" (Addis = AA).
 * Newer formats include region codes and letters: "AA-12345-A", "AM 2-12345".
 * We accept 2-3 letters, 1-5 digits, optional trailing letter, with optional separators.
 */
const PLATE_RE = /^[A-Z]{2,3}[-\s]?\d{1,5}[-\s]?[A-Z]{0,2}$/;

export function normalizePlate(input: string): string | null {
  const raw = String(input ?? '').toUpperCase().trim();
  if (!raw) return null;
  if (!PLATE_RE.test(raw)) return null;
  return raw.replace(/[-\s]/g, '');
}

export function isValidPlate(input: string): boolean {
  return normalizePlate(input) !== null;
}

export function maskPhone(phone: string): string {
  if (!phone) return '';
  return phone.replace(/(\+\d{2})\d{3}(\d{3})(\d{2})/, '$1***$3**');
}
