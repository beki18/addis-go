/**
 * Client for the Addis Go API.
 *
 * The base URL is derived from the browser so the same build works on a
 * laptop, in the preview iframe, and behind a reverse proxy. In development
 * the API runs on port 3000; override with NEXT_PUBLIC_API_BASE.
 */

export const API_BASE = (
  process.env.NEXT_PUBLIC_API_BASE ??
  (typeof window !== 'undefined'
    ? `${window.location.protocol}//${window.location.hostname}:3000`
    : 'http://localhost:3000')
).replace(/\/$/, '');

const ACCESS_TOKEN_KEY = 'addisgo.admin.token';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function getAccessToken(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(ACCESS_TOKEN_KEY);
}

export function setAccessToken(token: string | null) {
  if (typeof window === 'undefined') return;
  if (token) window.localStorage.setItem(ACCESS_TOKEN_KEY, token);
  else window.localStorage.removeItem(ACCESS_TOKEN_KEY);
}

/** Called when the API answers 401: try the rotating refresh token once. */
let refreshing: Promise<boolean> | null = null;

async function refreshSession(): Promise<boolean> {
  if (!refreshing) {
    refreshing = (async () => {
      try {
        const res = await fetch(`${API_BASE}/api/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({}),
        });
        if (!res.ok) return false;
        const data = (await res.json()) as { token?: string };
        if (!data.token) return false;
        setAccessToken(data.token);
        return true;
      } catch {
        return false;
      } finally {
        refreshing = null;
      }
    })();
  }
  return refreshing;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  body?: unknown;
  auth?: boolean;
  retry?: boolean;
}

export async function apiFetch<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, auth = true, retry = true } = options;

  const headers: Record<string, string> = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  const token = auth ? getAccessToken() : null;
  if (token) headers.authorization = `Bearer ${token}`;

  let res: Response;
  try {
    res = await fetch(`${API_BASE}/api${path}`, {
      method,
      headers,
      credentials: 'include',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Check your connection and try again.');
  }

  if (res.status === 401 && auth && retry) {
    const refreshed = await refreshSession();
    if (refreshed) return apiFetch<T>(path, { ...options, retry: false });
    setAccessToken(null);
  }

  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }

  if (!res.ok) {
    const message =
      data && typeof data === 'object' && 'error' in data
        ? String((data as { error: unknown }).error)
        : 'Something went wrong. Please try again.';
    throw new ApiError(res.status, message);
  }

  return data as T;
}

/** Upload files as multipart. Used for payment receipts in the admin panel. */
export async function apiUpload<T>(
  path: string,
  formData: FormData,
  method: 'POST' | 'PUT' = 'POST',
): Promise<T> {
  const token = getAccessToken();
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;

  const res = await fetch(`${API_BASE}/api${path}`, {
    method,
    headers,
    credentials: 'include',
    body: formData,
  });

  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }

  if (!res.ok) {
    const message =
      data && typeof data === 'object' && 'error' in data
        ? String((data as { error: unknown }).error)
        : 'Upload failed. Please try again.';
    throw new ApiError(res.status, message);
  }
  return data as T;
}

/* ---------------- shared shapes ---------------- */

export interface AdminUser {
  id: number;
  name: string;
  phone: string;
  role: 'customer' | 'driver' | 'admin';
  status: 'active' | 'suspended' | 'disabled';
  rating: number;
  tripsDone: number;
  fayda: string | null;
  createdAt: string;
}

export interface Kpis {
  customers30d: number;
  driversTotal: number;
  driversPending: number;
  driversAutoPass: number;
  driversOnline: number;
  requests24h: number;
  tripsCompleted: number;
  tripsActive: number;
  openTickets: number;
  openDisputes: number;
  pendingPayments: number;
  revenueBirr: number;
  revenue30dBirr: number;
  avgRating: number;
}

export interface DriverDocumentView {
  id: number;
  kind: 'fayda' | 'license' | 'car_photo' | 'car_video' | 'receipt' | 'profile';
  url: string;
  mimeType: string;
  sizeBytes: number;
}

export interface VerificationCheckView {
  id: number;
  provider: string;
  status: string;
  confidence: number | null;
  detectedMake: string | null;
  detectedModel: string | null;
  detectedColor: string | null;
  detectedPlate: string | null;
  plateMatch: boolean | null;
  reasons: string[];
  createdAt: string;
}

export interface DriverView {
  userId: number;
  name: string;
  phone: string;
  fayda: string | null;
  rating: number;
  tripsDone: number;
  createdAt: string;
  licenseNo: string;
  plate: string;
  carMake: string;
  carModel: string;
  carColor: string;
  verification: 'pending' | 'auto_pass' | 'review' | 'approved' | 'rejected';
  verifiedAt: string | null;
  rejectedReason: string | null;
  online: boolean;
  lat: number | null;
  lng: number | null;
  documents: DriverDocumentView[];
  checks: VerificationCheckView[];
  subscriptions: Array<{
    id: number;
    months: number;
    amountBirr: number;
    status: string;
    startsAt: string | null;
    expiresAt: string | null;
  }>;
}

export interface PaymentView {
  id: number;
  driverId: number;
  subscriptionId: number | null;
  provider: string;
  method: string;
  amountBirr: number;
  reference: string | null;
  status: 'pending' | 'approved' | 'rejected';
  reviewedBy: number | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  createdAt: string;
  driverName: string;
  driverPhone: string;
  receiptUrl: string | null;
}

export interface TripView {
  id: number;
  requestId: number | null;
  driverId: number;
  customerId: number;
  fareBirr: number;
  paymentMethod: string;
  status: string;
  pickupPin: string;
  startedAt: string;
  completedAt: string | null;
  customerName: string;
  driverName?: string;
  driverPhone?: string;
  plate?: string;
}

export interface DisputeView {
  id: number;
  tripId: number;
  raisedBy: number;
  reason: string;
  status: 'open' | 'under_review' | 'resolved';
  resolution: string | null;
  createdAt: string;
  resolvedAt: string | null;
  trip: TripView;
  raisedByName?: string;
  customerName?: string;
  driverName?: string;
}

export interface TicketView {
  id: number;
  userId: number;
  subject: string;
  body: string;
  status: 'open' | 'answered' | 'closed';
  reply: string | null;
  repliedAt: string | null;
  createdAt: string;
  userName: string;
  userPhone: string;
}

export interface PlanView {
  months: number;
  priceBirr: number;
  active: boolean;
  label: string | null;
}

export interface SettingsView {
  [key: string]: string;
}

export function formatBirr(amount: number): string {
  return `${new Intl.NumberFormat('en-ET').format(Math.round(amount))} ETB`;
}

export function formatDate(value: string | Date | null | undefined): string {
  if (!value) return '—';
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function timeAgo(value: string | Date | null | undefined): string {
  if (!value) return '—';
  const date = typeof value === 'string' ? new Date(value) : value;
  const seconds = Math.floor((Date.now() - date.getTime()) / 1000);
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  return `${days} d ago`;
}
