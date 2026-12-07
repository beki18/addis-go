/* End-to-end test of the Addis Go backend over real HTTP + WebSocket.
   Simulates: customer phone, driver phone, admin console. */
const BASE = 'http://localhost:3000';
let passed = 0, failed = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ FAIL: ${name} ${extra}`); }
};

async function j(method, path, body, token) {
  const r = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await r.json(); } catch {}
  return { status: r.status, data };
}

const WS = 'ws://localhost:3000/ws';
async function wsConnect(token) {
  const mod = await import('../node_modules/ws/index.js');
  const WebSocket = mod.default?.WebSocket || mod.WebSocket || mod.default;
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${WS}?token=${token}`);
    const msgs = [];
    ws.on('message', m => msgs.push(JSON.parse(m.toString())));
    ws.on('open', () => resolve({ ws, msgs }));
    ws.on('error', reject);
  });
}
const wait = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  console.log('— customer A registers with phone+OTP —');
  let r = await j('POST', '/api/auth/request-otp', { phone: '+251911000111' });
  ok('otp issued', r.data.devCode && r.data.purpose === 'register');
  r = await j('POST', '/api/auth/verify-otp', { phone: '+251911000111', code: r.data.devCode });
  const custA = r.data.token;
  ok('customer token issued', !!custA && r.data.mustComplete === 'profile');
  r = await j('POST', '/api/auth/complete-profile', { name: 'Marta Alemu', fayda: '123456789012' }, custA);
  ok('profile completed', r.data.user?.name === 'Marta Alemu');

  console.log('— customer A estimates Bole→Megenagna —');
  const locs = (await j('GET', '/api/locations')).data;
  const bole = locs.find(l => l.name === 'Bole Medhanialem'), megna = locs.find(l => l.name === 'Megenagna');
  r = await j('POST', '/api/estimate', { fromId: bole.id, toId: megna.id });
  ok('estimate', r.data.estimate === 500, `got ${JSON.stringify(r.data)}`);

  console.log('— customer A opens a WS and sends an offer of 440 —');
  const caws = await wsConnect(custA);
  r = await j('POST', '/api/rides', { fromId: bole.id, toId: megna.id, offer: 440, paymentMethod: 'cash' }, custA);
  ok('request created', r.data.requestId > 0 && r.data.pin?.length === 4);
  const reqId = r.data.requestId;
  await wait(300);

  console.log('— customer B registers (second phone) —');
  r = await j('POST', '/api/auth/request-otp', { phone: '+251911000222' });
  r = await j('POST', '/api/auth/verify-otp', { phone: '+251911000222', code: r.data.devCode });
  const custB = r.data.token;
  await j('POST', '/api/auth/complete-profile', { name: 'Dawit Tesfaye' }, custB);
  ok('customer B token', !!custB);

  console.log('— driver registers: OTP, profile, apply (Fayda+license+plate+photos) —');
  r = await j('POST', '/api/auth/request-otp', { phone: '+251922333444' });
  r = await j('POST', '/api/auth/verify-otp', { phone: '+251922333444', code: r.data.devCode });
  let drv = r.data.token;
  r = await j('POST', '/api/driver/apply', {
    name: 'Kebede Wolde', fayda: '987654321098', licenseNo: 'A4/123456',
    plate: '3 AA 24680', photos: ['front.jpg', 'side.jpg', 'interior.jpg'], video: 'walk.mp4',
  }, drv);
  ok('driver applied with AI result', r.data.ok && r.data.ai && ['pass', 'review'].includes(r.data.ai.status), JSON.stringify(r.data));
  drv = r.data.token; // refreshed token with driver role

  console.log('— driver subscribes (3 months) —');
  r = await j('POST', '/api/driver/subscribe', { months: 3, method: 'telebirr' }, drv);
  ok('subscription created', r.data.ok && r.data.amount === 750);

  console.log('— driver tries to go online before admin approval → blocked —');
  r = await j('POST', '/api/driver/online', {}, drv);
  ok('online blocked before verification', r.status === 403, JSON.stringify(r.data));

  console.log('— admin logs in and approves the driver —');
  r = await j('POST', '/api/admin/login', { phone: '900000', password: 'admin' });
  const adm = r.data.token;
  ok('admin login', !!adm);
  const drivers = (await j('GET', '/api/admin/drivers', null, adm)).data.drivers;
  const d0 = drivers.find(d => d.plate === '3 AA 24680');
  ok('driver in verification queue', d0 && d0.verified === 0);
  r = await j('POST', `/api/admin/drivers/${d0.id}/approve`, {}, adm);
  ok('driver approved', r.data.ok);

  console.log('— driver goes online with WS, sees the open request —');
  const dws = await wsConnect(drv);
  r = await j('POST', '/api/driver/online', { lat: 9.01, lng: 38.80 }, drv);
  ok('driver online', r.data.ok);
  r = await j('GET', '/api/driver/open-requests', null, drv);
  const openReq = r.data.requests.find(x => x.id === reqId);
  ok('driver sees customer offer', openReq?.offer === 440, JSON.stringify(r.data).slice(0, 200));

  console.log('— driver bids 400; customer gets WS push —');
  r = await j('POST', '/api/bids', { requestId: reqId, amount: 400 }, drv);
  ok('bid placed', r.data.ok);
  await wait(300);
  ok('customer WS notified of bid', caws.msgs.some(m => m.type === 'bid:new' && m.requestId === reqId), JSON.stringify(caws.msgs));

  console.log('— customer accepts the real driver bid —');
  const bids = (await j('GET', '/api/rides/active', null, custA)).data.bids;
  ok('customer sees driver bid', bids.length === 1 && bids[0].amount === 400);
  r = await j('POST', '/api/rides/accept', { bidId: bids[0].id }, custA);
  ok('accepted: got PIN + driver info', r.data.ok && r.data.pin?.length === 4 && r.data.driver?.name === 'Kebede Wolde', JSON.stringify(r.data));

  console.log('— driver sees won ride, completes it —');
  r = await j('GET', '/api/driver/won-ride', null, drv);
  ok('won ride visible with PIN', r.data.trip?.pin?.length === 4 && r.data.trip.fare === 400, JSON.stringify(r.data).slice(0, 200));
  r = await j('POST', '/api/driver/complete-trip', {}, drv);
  ok('trip completed', r.data.ok);

  console.log('— customer rates the driver 5 stars —');
  const meA = (await j('GET', '/api/me', null, custA)).data;
  const tripRows = (await j('GET', '/api/admin/trips', null, adm)).data.trips;
  const trip = tripRows.find(t => t.request_id === reqId);
  r = await j('POST', '/api/trips/rate', { tripId: trip.id, stars: 5, by: 'customer' }, custA);
  ok('rated 5 stars', r.data.ok);

  console.log('— customer raises a support ticket; admin replies —');
  r = await j('POST', '/api/tickets', { subject: 'Ride', body: 'Driver was 10 minutes late.' }, custA);
  ok('ticket created', r.data.ok);
  const tickets = (await j('GET', '/api/admin/tickets', null, adm)).data.tickets;
  r = await j('POST', `/api/admin/tickets/${tickets[0].id}/reply`, { reply: 'Sorry — we warned the driver.' }, adm);
  ok('admin replied', r.data.ok);
  const mine = (await j('GET', '/api/tickets/mine', null, custA)).data.tickets;
  ok('customer sees reply', mine[0]?.reply?.includes('warned'));

  console.log('— admin KPIs & plan pricing —');
  const ov = (await j('GET', '/api/admin/overview', null, adm)).data;
  ok('KPIs: 2 customers, 1 driver, 1 completed trip', ov.customers === 2 && ov.drivers === 1 && ov.completedTrips === 1, JSON.stringify(ov));
  r = await j('POST', '/api/admin/plans', { months: 3, price: 850 }, adm);
  const plans = (await j('GET', '/api/plans')).data.plans;
  ok('plan price changed to 850', plans.find(p => p.months === 3).price_birr === 850);

  console.log('— security checks —');
  r = await j('GET', '/api/admin/overview', null, custA);
  ok('customer cannot call admin API', r.status === 403);
  r = await j('POST', '/api/bids', { requestId: 999, amount: 100 }, custB);
  ok('customer cannot bid', r.status === 403);
  r = await j('POST', '/api/auth/verify-otp', { phone: '+251911000111', code: '0000' });
  ok('wrong OTP rejected', r.status === 400);

  caws.ws.close(); dws.ws.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(2); });
