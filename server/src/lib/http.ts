/**
 * Route parameters arrive as strings. Anything that is not a positive
 * integer must be rejected before it reaches a query, otherwise "abc" turns
 * into NaN and surfaces as a database error instead of a clear 400.
 */
export function paramInt(value: unknown, name = 'id'): number | null {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) return null;
  return n;
}

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}
