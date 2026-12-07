/**
 * End-to-end test for the Addis Go API.
 *
 * Runs against a live server and the real Postgres database.
 * Usage:  npm test            (server must be running on PORT)
 *         RESET_DB=1 npm test  (truncate the tables first)
 */
const BASE = `http://localhost:${process.env.PORT ?? 3000}/api`;
const ADMIN_PHONE = process.env.ADMIN_PHONE ?? '900000';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? 'ChangeThisAdminPassword123';

let passed = 0;
let failed = 0;
const failures: string[] = [];

function ok(label: string, condition: boolean, detail?: unknown) {
  if (condition) {
    passed++;
    console.log(`  \u2713 ${label}`);
  } else {
    failed++;
    failures.push(label);
    console.log(`  \u2717 ${label}${detail !== undefined ? ` -> ${JSON.stringify(detail)}` : ''}`);
  }
}

function section(name: string) {
  console.log(`\n\u2014 ${name} \u2014`);
}

async function api(
  path: string,
  options: { method?: string; body?: unknown; token?: string; raw?: boolean } = {},
): Promise<{ status: number; data: any }> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers['content-type'] = 'application/json';
  if (options.token) headers.authorization = `Bearer ${options.token}`;

  const res = await fetch(BASE + path, {
    method: options.method ?? (options.body !== undefined ? 'POST' : 'GET'),
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text();
  let data: any = text;
  if (!options.raw) {
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
  }
  return { status: res.status, data };
}

/** Register a phone and return the access token. */
async function signUp(phone: string): Promise<{ token: string; user: any }> {
  const req = await api('/auth/request-otp', { body: { phone } });
  const code = req.data.devCode;
  if (!code) throw new Error(`No devCode returned for ${phone}: ${JSON.stringify(req.data)}`);
  const ver = await api('/auth/verify-otp', { body: { phone, code } });
  return { token: ver.data.token, user: ver.data.user };
}

/** A 1x1 PNG, used as a stand-in for a real photo upload. */
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

type FileSpec = Buffer | Buffer[];

function pngForm(fields: Record<string, string>, files: Record<string, FileSpec>) {
  const boundary = '----agtest' + Math.random().toString(36).slice(2);
  const parts: Buffer[] = [];
  for (const [name, value] of Object.entries(fields)) {
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
      ),
    );
  }
  for (const [name, spec] of Object.entries(files)) {
    const list = Array.isArray(spec) ? spec : [spec];
    list.forEach((buf, index) => {
      parts.push(
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="${name}"; filename="${name}-${index}.png"\r\nContent-Type: image/png\r\n\r\n`,
        ),
        buf,
        Buffer.from('\r\n'),
      );
    });
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  return { boundary, body: Buffer.concat(parts) };
}

async function multipart(path: string, fields: Record<string, string>, files: Record<string, FileSpec>, token: string) {
  const { boundary, body } = pngForm(fields, files);
  const res = await fetch(BASE + path, {
    method: 'POST',
    headers: {
      'content-type': `multipart/form-data; boundary=${boundary}`,
      authorization: `Bearer ${token}`,
    },
    body,
  });
  const text = await res.text();
  let data: any = text;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    /* keep raw */
  }
  return { status: res.status, data };
}

async function main() {
  console.log(`Addis Go API end-to-end test -> ${BASE}`);

  const health = await api('/health');
  ok('server is healthy', health.status === 200 && health.data.ok === true, health.data);

  /* ---------------- auth ---------------- */
  section('Customer signs up with phone + OTP + Fayda');

  const phone = `09${String(Math.floor(10000000 + Math.random() * 89999999))}`;
  const otpReq = await api('/auth/request-otp', { body: { phone } });
  ok('OTP request accepted', otpReq.status === 200 && otpReq.data.ok === true, otpReq.data);

  const otpVerify = await api('/auth/verify-otp', {
    body: { phone, code: otpReq.data.devCode },
  });
  ok('OTP verified and account created', otpVerify.status === 200 && !!otpVerify.data.token, otpVerify.data);
  ok('new account must complete Fayda', otpVerify.data.mustComplete === 'fayda', otpVerify.data.mustComplete);

  const customerToken = otpVerify.data.token;

  const badProfile = await api('/auth/complete-profile', {
    token: customerToken,
    body: { name: 'Test Customer', fayda: '123' },
  });
  ok('Fayda must be 12 digits', badProfile.status === 400, badProfile.data);

  const fayda = `12${Math.floor(1000000000 + Math.random() * 8999999999)}`;
  const profile = await api('/auth/complete-profile', {
    token: customerToken,
    body: { name: 'Test Customer', fayda },
  });
  ok('profile completed with Fayda', profile.status === 200 && profile.data.user.fayda === fayda, profile.data);

  const me = await api('/auth/me', { token: customerToken });
  ok('GET /auth/me returns the user', me.status === 200 && me.data.user.phone.startsWith('+251'), me.data);

  const noAuth = await api('/auth/me');
  ok('protected route rejects anonymous', noAuth.status === 401, noAuth.data);

  /* ---------------- locations & estimate ---------------- */
  section('Locations and fare estimate');

  const locs = await api('/locations');
  ok('locations are seeded', locs.status === 200 && locs.data.locations.length >= 20, locs.data.locations?.length);

  const estimate = await api('/estimate', {
    body: { fromId: locs.data.locations[0].id, toId: locs.data.locations[5].id },
  });
  ok('estimate returns km, fare and minutes', estimate.status === 200 && estimate.data.estimate > 0, estimate.data);

  const sameLoc = await api('/estimate', {
    body: { fromId: locs.data.locations[0].id, toId: locs.data.locations[0].id },
  });
  ok('same pick-up and drop-off is rejected', sameLoc.status === 400, sameLoc.data);

  /* ---------------- driver registration ---------------- */
  section('Driver registers with licence, plate, photos and video');

  const driverPhone = `09${String(Math.floor(10000000 + Math.random() * 89999999))}`;
  const driver = await signUp(driverPhone);
  await api('/auth/complete-profile', {
    token: driver.token,
    body: { name: 'Test Driver', fayda: `12${Math.floor(1000000000 + Math.random() * 8999999999)}` },
  });

  const badPlate = await multipart(
    '/driver/apply',
    { name: 'Test Driver', fayda: '123456789012', licenseNo: 'AA-998877', plate: 'not a plate' },
    { faydaPhoto: TINY_PNG, licensePhoto: TINY_PNG, carPhotos: [TINY_PNG, TINY_PNG] },
    driver.token,
  );
  ok('invalid plate is rejected', badPlate.status === 400, badPlate.data);

  const apply = await multipart(
    '/driver/apply',
    {
      name: 'Test Driver',
      fayda: `12${Math.floor(1000000000 + Math.random() * 8999999999)}`,
      licenseNo: 'AA-998877',
      plate: 'AA 12345',
    },
    {
      faydaPhoto: TINY_PNG,
      licensePhoto: TINY_PNG,
      carPhotos: [TINY_PNG, TINY_PNG],
    },
    driver.token,
  );
  ok('driver application accepted', apply.status === 200 && apply.data.ok === true, apply.data);
  ok('vehicle check result returned', !!apply.data.check?.status, apply.data.check);
  ok('driver role assigned', apply.data.status !== undefined, apply.data);

  const reapply = await multipart(
    '/driver/apply',
    { name: 'Test Driver', fayda: '123456789012', licenseNo: 'AA-998877', plate: 'AA 12345' },
    { faydaPhoto: TINY_PNG, licensePhoto: TINY_PNG, carPhotos: [TINY_PNG, TINY_PNG] },
    driver.token,
  );
  ok('a second application while one is pending is refused', reapply.status === 409, reapply.data);

  const goOnlineEarly = await api('/driver/online', {
    token: driver.token,
    body: { lat: 9.01, lng: 38.78 },
  });
  ok('cannot go online before verification + subscription', goOnlineEarly.status === 403, goOnlineEarly.data);

  /* ---------------- admin ---------------- */
  section('Admin signs in and reviews the application');

  const adminLogin = await api('/auth/admin/login', {
    body: { phone: ADMIN_PHONE, password: ADMIN_PASSWORD },
  });
  ok('admin signs in', adminLogin.status === 200 && !!adminLogin.data.token, adminLogin.data);

  const badAdmin = await api('/auth/admin/login', {
    body: { phone: ADMIN_PHONE, password: 'wrong-password' },
  });
  ok('wrong admin password is rejected', badAdmin.status === 401, badAdmin.data);

  const adminToken = adminLogin.data.token;

  const notAdmin = await api('/admin/overview', { token: customerToken });
  ok('customer cannot reach admin API', notAdmin.status === 403, notAdmin.data);

  const overview = await api('/admin/overview', { token: adminToken });
  ok('admin overview loads', overview.status === 200 && !!overview.data.kpis, overview.data);

  const driverId = apply.data.userId ?? me.data.user.id;
  const queue = await api('/admin/drivers?status=pending', { token: adminToken });
  ok('verification queue lists the new driver', queue.status === 200 && queue.data.drivers.length >= 1, queue.data.drivers?.length);

  const driverRow = queue.data.drivers.find((d: any) => d.phone === `+251${driverPhone.slice(1)}`);
  ok('driver appears in the queue with uploaded documents', !!driverRow && driverRow.documents.length >= 3, driverRow?.documents?.length);
  ok('driver appears in the queue with a check result', !!driverRow && driverRow.checks.length >= 1, driverRow?.checks?.length);

  /* ---------------- subscription + payment ---------------- */
  section('Driver subscribes, uploads a receipt, admin approves');

  const subscribe = await api('/subscriptions/subscribe', {
    token: driver.token,
    body: { months: 3, method: 'telebirr', reference: 'TXN-TEST-001' },
  });
  ok('subscription created as pending payment', subscribe.status === 200 && subscribe.data.status === 'pending_payment', subscribe.data);
  ok('payment instructions returned', typeof subscribe.data.instructions === 'string' && subscribe.data.instructions.length > 20, subscribe.data.instructions);

  const paymentId = subscribe.data.paymentId;

  const stillNotOnline = await api('/driver/online', {
    token: driver.token,
    body: { lat: 9.01, lng: 38.78 },
  });
  ok('pending subscription does not grant going online', stillNotOnline.status === 403, stillNotOnline.data);

  const { boundary, body } = pngForm({ reference: 'TXN-TEST-001' }, { receipt: TINY_PNG });
  const receiptRes = await fetch(`${BASE}/subscriptions/subscribe/${paymentId}/receipt`, {
    method: 'POST',
    headers: {
      'content-type': `multipart/form-data; boundary=${boundary}`,
      authorization: `Bearer ${driver.token}`,
    },
    body,
  });
  const receiptData = (await receiptRes.json()) as any;
  ok('receipt uploaded', receiptRes.status === 200 && receiptData.ok === true, receiptData);

  const pendingPayments = await api('/admin/payments?status=pending', { token: adminToken });
  ok('payment sits in the admin queue', pendingPayments.status === 200 && pendingPayments.data.payments.length >= 1, pendingPayments.data.payments?.length);
  ok('pending payment has a receipt image', !!pendingPayments.data.payments.find((p: any) => p.id === paymentId)?.receiptUrl, pendingPayments.data.payments?.[0]);

  const approve = await api(`/admin/payments/${paymentId}/decision`, {
    token: adminToken,
    body: { approve: true, note: 'Verified against the Telebirr statement.' },
  });
  ok('admin approves the payment', approve.status === 200 && approve.data.status === 'approved', approve.data);

  const reApprove = await api(`/admin/payments/${paymentId}/decision`, {
    token: adminToken,
    body: { approve: true },
  });
  ok('a reviewed payment cannot be approved twice', reApprove.status === 400, reApprove.data);

  const driverMe = await api('/auth/me', { token: driver.token });
  ok('subscription is now active', driverMe.data.subscriptionActive === true, driverMe.data.subscription);
  ok('subscription has an expiry date', !!driverMe.data.subscription?.expiresAt, driverMe.data.subscription);

  /* ---------------- verification approval ---------------- */
  section('Admin approves the driver documents');

  const approveDriver = await api(`/admin/drivers/${driverRow.userId}/verify`, {
    token: adminToken,
    body: { approve: true },
  });
  ok('driver approved', approveDriver.status === 200 && approveDriver.data.status === 'approved', approveDriver.data);

  const online = await api('/driver/online', {
    token: driver.token,
    body: { lat: 9.019, lng: 38.8245 },
  });
  ok('driver can go online once approved and paid', online.status === 200 && online.data.online === true, online.data);

  /* ---------------- ride, bid, accept ---------------- */
  section('Customer requests a ride, driver bids, customer accepts');

  const from = locs.data.locations[0];
  const to = locs.data.locations[7];

  const ride = await api('/rides', {
    token: customerToken,
    body: { fromId: from.id, toId: to.id, offer: estimate.data.estimate, paymentMethod: 'telebirr' },
  });
  ok('ride request created', ride.status === 200 && !!ride.data.requestId, ride.data);
  ok('pickup PIN issued', /^\d{4}$/.test(ride.data.pickupPin), ride.data.pickupPin);

  const openRequests = await api('/driver/open-requests', { token: driver.token });
  ok('online driver sees the open request', openRequests.status === 200 && openRequests.data.requests.length >= 1, openRequests.data.requests?.length);

  const bid = await api('/bids', {
    token: driver.token,
    body: { requestId: ride.data.requestId, amount: estimate.data.estimate - 20 },
  });
  ok('driver places a bid', bid.status === 200 && bid.data.amountBirr > 0, bid.data);

  const rebid = await api('/bids', {
    token: driver.token,
    body: { requestId: ride.data.requestId, amount: estimate.data.estimate - 30 },
  });
  ok('driver can update their bid', rebid.status === 200, rebid.data);

  const active = await api('/rides/active', { token: customerToken });
  ok('customer sees the bid', active.status === 200 && active.data.bids.length === 1, active.data.bids?.length);
  ok('bid shows driver car and plate', !!active.data.bids[0]?.driver?.plate, active.data.bids?.[0]);

  const accept = await api('/rides/accept', {
    token: customerToken,
    body: { bidId: active.data.bids[0].id },
  });
  ok('customer accepts the bid', accept.status === 200 && !!accept.data.trip?.id, accept.data);
  ok('trip fare equals the accepted bid', accept.data.fareBirr === estimate.data.estimate - 30, accept.data.fareBirr);

  const doubleAccept = await api('/rides/accept', {
    token: customerToken,
    body: { bidId: active.data.bids[0].id },
  });
  ok('the same bid cannot be accepted twice', doubleAccept.status === 400, doubleAccept.data);

  /* ---------------- trip lifecycle ---------------- */
  section('Trip completes and both sides rate');

  const complete = await api('/driver/complete-trip', { method: 'POST', token: driver.token });
  ok('driver completes the trip', complete.status === 200 && complete.data.ok === true, complete.data);

  const rate = await api('/support/trips/rate', {
    token: customerToken,
    body: { tripId: accept.data.trip.id, stars: 5 },
  });
  ok('customer rates the driver', rate.status === 200 && rate.data.ok === true, rate.data);

  const rateAgain = await api('/support/trips/rate', {
    token: customerToken,
    body: { tripId: accept.data.trip.id, stars: 4 },
  });
  ok(
    'a trip can only be rated once',
    rateAgain.status === 400 && rateAgain.data.error === 'You already rated this trip.',
    rateAgain.data,
  );

  const driverMe2 = await api('/auth/me', { token: driver.token });
  ok('driver rating reflects the review', Number(driverMe2.data.user.rating) === 5, driverMe2.data.user.rating);

  /* ---------------- disputes & support ---------------- */
  section('Disputes and support tickets');

  const dispute = await api('/support/disputes', {
    token: customerToken,
    body: { tripId: accept.data.trip.id, reason: 'The driver charged more than the agreed fare.' },
  });
  ok('customer raises a dispute', dispute.status === 200 && dispute.data.ok === true, dispute.data);

  const disputes = await api('/admin/disputes', { token: adminToken });
  ok('admin sees the dispute', disputes.status === 200 && disputes.data.disputes.length >= 1, disputes.data.disputes?.length);

  const resolve = await api(`/admin/disputes/${disputes.data.disputes[0].id}/resolve`, {
    token: adminToken,
    body: { status: 'resolved', resolution: 'Refunded the difference in cash.' },
  });
  ok('admin resolves the dispute', resolve.status === 200, resolve.data);

  const ticket = await api('/support/tickets', {
    token: customerToken,
    body: { subject: 'Ride', body: 'The driver was waiting at the wrong entrance for ten minutes.' },
  });
  ok('customer opens a support ticket', ticket.status === 200 && ticket.data.ok === true, ticket.data);

  const tickets = await api('/admin/tickets', { token: adminToken });
  ok('admin sees the ticket', tickets.status === 200 && tickets.data.tickets.length >= 1, tickets.data.tickets?.length);

  const reply = await api(`/admin/tickets/${ticket.data.ticket.id}/reply`, {
    token: adminToken,
    body: { reply: 'Sorry about that. We have spoken to the driver.' },
  });
  ok('admin replies to the ticket', reply.status === 200, reply.data);

  const myTickets = await api('/support/tickets/mine', { token: customerToken });
  ok('customer sees the reply', myTickets.status === 200 && !!myTickets.data.tickets[0].reply, myTickets.data);

  /* ---------------- pricing ---------------- */
  section('Admin pricing controls');

  const plans = await api('/subscriptions/plans');
  ok('plans are listed', plans.status === 200 && plans.data.plans.length === 3, plans.data.plans?.length);

  const setPrice = await api('/admin/plans', {
    token: adminToken,
    body: { months: 1, priceBirr: 350 },
  });
  ok('admin updates plan pricing', setPrice.status === 200, setPrice.data);

  const plansAfter = await api('/subscriptions/plans');
  ok('new price is live', plansAfter.data.plans.find((p: any) => p.months === 1)?.priceBirr === 350, plansAfter.data.plans);

  /* ---------------- summary ---------------- */
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) {
    console.log('\nFailures:');
    for (const f of failures) console.log(`  - ${f}`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Test run crashed:', err);
  process.exit(1);
});
