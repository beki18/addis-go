import {
  pgTable,
  pgEnum,
  serial,
  text,
  integer,
  real,
  boolean,
  timestamp,
  jsonb,
  uniqueIndex,
  index,
} from 'drizzle-orm/pg-core';

export const userRole = pgEnum('user_role', ['customer', 'driver', 'admin']);
export const userStatus = pgEnum('user_status', ['active', 'suspended', 'disabled']);
export const docKind = pgEnum('doc_kind', [
  'fayda',
  'license',
  'car_photo',
  'car_video',
  'receipt',
  'profile',
]);
export const verificationStatus = pgEnum('verification_status', [
  'pending',
  'auto_pass',
  'review',
  'approved',
  'rejected',
]);
export const subscriptionStatus = pgEnum('subscription_status', [
  'pending_payment',
  'active',
  'expired',
  'cancelled',
]);
export const paymentStatus = pgEnum('payment_status', [
  'pending',
  'approved',
  'rejected',
]);
export const paymentMethod = pgEnum('payment_method', [
  'telebirr',
  'cbe_birr',
  'cash',
  'bank',
]);
export const requestStatus = pgEnum('request_status', [
  'searching',
  'matched',
  'cancelled',
  'expired',
]);
export const tripStatus = pgEnum('trip_status', [
  'active',
  'arrived',
  'completed',
  'cancelled',
  'disputed',
]);
export const disputeStatus = pgEnum('dispute_status', [
  'open',
  'under_review',
  'resolved',
]);
export const ticketStatus = pgEnum('ticket_status', ['open', 'answered', 'closed']);

/* ---------------- users ---------------- */

export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    role: userRole('role').notNull().default('customer'),
    status: userStatus('status').notNull().default('active'),
    phone: text('phone').notNull(),
    name: text('name').notNull().default(''),
    passwordHash: text('password_hash'),
    fayda: text('fayda'),
    faydaVerified: boolean('fayda_verified').notNull().default(false),
    rating: real('rating').notNull().default(5),
    tripsDone: integer('trips_done').notNull().default(0),
    phoneVerifiedAt: timestamp('phone_verified_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('users_phone_key').on(t.phone), index('users_role_idx').on(t.role)],
);

/* ---------------- auth ---------------- */

export const otpCodes = pgTable(
  'otp_codes',
  {
    id: serial('id').primaryKey(),
    phone: text('phone').notNull(),
    codeHash: text('code_hash').notNull(),
    purpose: text('purpose').notNull().default('register'),
    attempts: integer('attempts').notNull().default(0),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('otp_phone_idx').on(t.phone)],
);

export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    userAgent: text('user_agent'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('refresh_token_hash_key').on(t.tokenHash),
    index('refresh_user_idx').on(t.userId),
  ],
);

/* ---------------- driver profile ---------------- */

export const driverProfiles = pgTable(
  'driver_profiles',
  {
    userId: integer('user_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    licenseNo: text('license_no').notNull(),
    plate: text('plate').notNull(),
    carMake: text('car_make').notNull().default(''),
    carModel: text('car_model').notNull().default(''),
    carColor: text('car_color').notNull().default(''),
    verification: verificationStatus('verification').notNull().default('pending'),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    rejectedReason: text('rejected_reason'),
    online: boolean('online').notNull().default(false),
    lat: real('lat'),
    lng: real('lng'),
    heading: real('heading'),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('driver_verification_idx').on(t.verification), index('driver_online_idx').on(t.online)],
);

export const driverDocuments = pgTable(
  'driver_documents',
  {
    id: serial('id').primaryKey(),
    driverId: integer('driver_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: docKind('kind').notNull(),
    storageKey: text('storage_key').notNull(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('driver_docs_driver_idx').on(t.driverId)],
);

export const verificationChecks = pgTable(
  'verification_checks',
  {
    id: serial('id').primaryKey(),
    driverId: integer('driver_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    status: verificationStatus('status').notNull(),
    confidence: real('confidence'),
    detectedMake: text('detected_make'),
    detectedModel: text('detected_model'),
    detectedColor: text('detected_color'),
    detectedPlate: text('detected_plate'),
    plateMatch: boolean('plate_match'),
    reasons: jsonb('reasons').$type<string[]>().notNull().default([]),
    raw: jsonb('raw').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('verification_driver_idx').on(t.driverId)],
);

/* ---------------- plans & subscriptions ---------------- */

export const plans = pgTable(
  'plans',
  {
    months: integer('months').primaryKey(),
    priceBirr: integer('price_birr').notNull(),
    active: boolean('active').notNull().default(true),
    label: text('label'),
  },
);

export const subscriptions = pgTable(
  'subscriptions',
  {
    id: serial('id').primaryKey(),
    driverId: integer('driver_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    months: integer('months').notNull(),
    amountBirr: integer('amount_birr').notNull(),
    status: subscriptionStatus('status').notNull().default('pending_payment'),
    method: paymentMethod('method').notNull().default('telebirr'),
    startsAt: timestamp('starts_at', { withTimezone: true }),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('subscription_driver_idx').on(t.driverId)],
);

export const payments = pgTable(
  'payments',
  {
    id: serial('id').primaryKey(),
    driverId: integer('driver_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    subscriptionId: integer('subscription_id').references(() => subscriptions.id, {
      onDelete: 'set null',
    }),
    provider: text('provider').notNull().default('manual'),
    method: paymentMethod('method').notNull(),
    amountBirr: integer('amount_birr').notNull(),
    reference: text('reference'),
    receiptDocId: integer('receipt_doc_id').references(() => driverDocuments.id, {
      onDelete: 'set null',
    }),
    status: paymentStatus('status').notNull().default('pending'),
    reviewedBy: integer('reviewed_by').references(() => users.id, { onDelete: 'set null' }),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    reviewNote: text('review_note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('payment_driver_idx').on(t.driverId), index('payment_status_idx').on(t.status)],
);

/* ---------------- geo ---------------- */

export const locations = pgTable(
  'locations',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull(),
    lat: real('lat').notNull(),
    lng: real('lng').notNull(),
    active: boolean('active').notNull().default(true),
  },
  (t) => [uniqueIndex('locations_name_key').on(t.name)],
);

/* ---------------- rides ---------------- */

export const rideRequests = pgTable(
  'ride_requests',
  {
    id: serial('id').primaryKey(),
    customerId: integer('customer_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    fromLocationId: integer('from_location_id')
      .notNull()
      .references(() => locations.id),
    toLocationId: integer('to_location_id')
      .notNull()
      .references(() => locations.id),
    distanceKm: real('distance_km').notNull(),
    estimateBirr: integer('estimate_birr').notNull(),
    offerBirr: integer('offer_birr').notNull(),
    paymentMethod: paymentMethod('payment_method').notNull().default('cash'),
    status: requestStatus('status').notNull().default('searching'),
    pickupPin: text('pickup_pin').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    matchedAt: timestamp('matched_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('request_customer_idx').on(t.customerId), index('request_status_idx').on(t.status)],
);

export const bids = pgTable(
  'bids',
  {
    id: serial('id').primaryKey(),
    requestId: integer('request_id')
      .notNull()
      .references(() => rideRequests.id, { onDelete: 'cascade' }),
    driverId: integer('driver_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    amountBirr: integer('amount_birr').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('bid_request_driver_key').on(t.requestId, t.driverId),
    index('bid_request_idx').on(t.requestId),
  ],
);

export const trips = pgTable(
  'trips',
  {
    id: serial('id').primaryKey(),
    requestId: integer('request_id').references(() => rideRequests.id, { onDelete: 'set null' }),
    driverId: integer('driver_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    customerId: integer('customer_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    fareBirr: integer('fare_birr').notNull(),
    paymentMethod: paymentMethod('payment_method').notNull().default('cash'),
    status: tripStatus('status').notNull().default('active'),
    pickupPin: text('pickup_pin').notNull(),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancelReason: text('cancel_reason'),
  },
  (t) => [index('trip_driver_idx').on(t.driverId), index('trip_customer_idx').on(t.customerId)],
);

export const ratings = pgTable(
  'ratings',
  {
    id: serial('id').primaryKey(),
    tripId: integer('trip_id')
      .notNull()
      .references(() => trips.id, { onDelete: 'cascade' }),
    raterId: integer('rater_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    rateeId: integer('ratee_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    stars: integer('stars').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('rating_trip_rater_key').on(t.tripId, t.raterId)],
);

export const disputes = pgTable(
  'disputes',
  {
    id: serial('id').primaryKey(),
    tripId: integer('trip_id')
      .notNull()
      .references(() => trips.id, { onDelete: 'cascade' }),
    raisedBy: integer('raised_by')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    reason: text('reason').notNull(),
    status: disputeStatus('status').notNull().default('open'),
    resolution: text('resolution'),
    resolvedBy: integer('resolved_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  },
  (t) => [index('dispute_status_idx').on(t.status)],
);

export const sosAlerts = pgTable(
  'sos_alerts',
  {
    id: serial('id').primaryKey(),
    tripId: integer('trip_id')
      .notNull()
      .references(() => trips.id, { onDelete: 'cascade' }),
    raisedBy: integer('raised_by')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    lat: real('lat'),
    lng: real('lng'),
    handledBy: integer('handled_by').references(() => users.id, { onDelete: 'set null' }),
    handledAt: timestamp('handled_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('sos_trip_idx').on(t.tripId)],
);

/* ---------------- support ---------------- */

export const tickets = pgTable(
  'tickets',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    subject: text('subject').notNull(),
    body: text('body').notNull(),
    status: ticketStatus('status').notNull().default('open'),
    reply: text('reply'),
    repliedBy: integer('replied_by').references(() => users.id, { onDelete: 'set null' }),
    repliedAt: timestamp('replied_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('ticket_user_idx').on(t.userId), index('ticket_status_idx').on(t.status)],
);

/* ---------------- ops ---------------- */

export const settings = pgTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

export const adminAuditLog = pgTable(
  'admin_audit_log',
  {
    id: serial('id').primaryKey(),
    adminId: integer('admin_id').references(() => users.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    entity: text('entity').notNull(),
    entityId: text('entity_id'),
    meta: jsonb('meta').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('audit_admin_idx').on(t.adminId)],
);

export type User = typeof users.$inferSelect;
export type DriverProfile = typeof driverProfiles.$inferSelect;
export type RideRequest = typeof rideRequests.$inferSelect;
export type Bid = typeof bids.$inferSelect;
export type Trip = typeof trips.$inferSelect;
export type Subscription = typeof subscriptions.$inferSelect;
export type Payment = typeof payments.$inferSelect;
export type Plan = typeof plans.$inferSelect;
export type Location = typeof locations.$inferSelect;
export type DriverDocument = typeof driverDocuments.$inferSelect;
export type VerificationCheck = typeof verificationChecks.$inferSelect;
export type Ticket = typeof tickets.$inferSelect;
