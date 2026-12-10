/* End-to-end test of the Addis Go backend over real HTTP + WebSocket.
   Simulates: customer phone, driver phone, admin console.
   v2: map-coordinate rides (Nominatim-style from/to), route options,
   live driver position tracking. */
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

async function wsConnect(token) {
  const mod = await import('../node_modules/ws/index.js');
  const WebSocket = mod.default?.WebSocket || mod.WebSocket || mod.default;
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://localhost:3000/ws?token=${token}`);
    const msgs = [];
    ws.on('message', m => msgs.push(JSON.parse(m.toString())));
    ws.on('open', () => resolve({ ws, msgs }));
    ws.on('error', reject);
  });
}
const wait = ms => new Promise(r => setTimeout(r, ms));

const NOAH = { name: 'Noah Green Park (Yeka)', lat: 9.033, lng: 38.804 };
const SKYLIGHT = { name: 'Skylight Hotel', lat: 9.0214, lng: 38.7648 };

(async () => {
  console.log('— map place search —');
  let r = await j('GET', '/api/places/search?q=noah%20green');
  ok('search finds Noah Green Park', r.data.places?.some(p => p.name.includes('Noah Green')), JSON.stringify(r.data).slice(0, 150));
  r = await j('GET', '/api/places/search?q=skylight');
  ok('search finds Skylight Hotel', r.data.places?.some(p => p.name === 'Skylight Hotel'));
  r = await j('GET', `/api/places/reverse?lat=${SKYLIGHT.lat}&lng=${SKYLIGHT.lng}`);
  ok('reverse geocode returns a name', !!r.data.name);

  console.log('— estimate with route options —');
  r = await j('POST', '/api/estimate', { from: NOAH, to: SKYLIGHT });
  const opts = r.data.options || [];
  ok('estimate has km + per-category fares', r.data.km > 3 && r.data.perCategory?.economy?.estimate >= 400, JSON.stringify(r.data).slice(0, 120));
  ok('multiple route options', opts.length >= 2, `got ${opts.length}`);
  ok('exactly one recommended route', opts.filter(o => o.recommended).length === 1);
  ok('routes have congestion signal', opts.every(o => o.congestion != null));

  console.log('— customer A registers with phone+OTP —');
  r = await j('POST', '/api/auth/request-otp', { phone: '+251911000111' });
  r = await j('POST', '/api/auth/verify-otp', { phone: '+251911000111', code: r.data.devCode });
  const custA = r.data.token;
  await j('POST', '/api/auth/complete-profile', { name: 'Marta Alemu', fayda: '123456789012' }, custA);
  ok('customer registered', !!custA);

  console.log('— customer A opens WS and requests a ride by map coordinates —');
  const caws = await wsConnect(custA);
  r = await j('POST', '/api/rides', { from: NOAH, to: SKYLIGHT, category: 'economy', paymentMethod: 'cash' }, custA);
  ok('ride created from map coordinates', r.data.requestId > 0 && r.data.pin?.length === 4, JSON.stringify(r.data).slice(0, 200));
  ok('system estimate present (no customer offer)', r.data.estimate > 0 && r.data.breakdown?.category === 'economy', JSON.stringify(r.data.estimate));
  const anchor = r.data.estimate;
  const reqId = r.data.requestId;
  await wait(300);

  console.log('— driver registers, subscribes, admin approves, goes online near the pickup —');
  r = await j('POST', '/api/auth/request-otp', { phone: '+251922333444' });
  r = await j('POST', '/api/auth/verify-otp', { phone: '+251922333444', code: r.data.devCode });
  let drv = r.data.token;
  await j('POST', '/api/auth/complete-profile', { name: 'Kebede Wolde' }, drv);
  r = await j('POST', '/api/driver/apply', {
    name: 'Kebede Wolde', fayda: '987654321098', licenseNo: 'A4/123456',
    plate: '3 AA 24680', category: 'economy', photos: ['front.jpg', 'side.jpg', 'interior.jpg'], video: 'walk.mp4',
  }, drv);
  drv = r.data.token;
  ok('driver applied', r.data.ok === true);
  await j('POST', '/api/driver/subscribe', { months: 3, method: 'telebirr' }, drv);
  r = await j('POST', '/api/admin/login', { phone: '900000', password: 'admin' });
  const adm = r.data.token;
  const drivers = (await j('GET', '/api/admin/drivers', null, adm)).data.drivers;
  await j('POST', `/api/admin/drivers/${drivers[0].id}/approve`, {}, adm);
  r = await j('POST', '/api/driver/online', { lat: 9.031, lng: 38.801 }, drv);
  ok('driver online', r.data.ok === true);

  console.log('— driver sees the request with distance from his position —');
  r = await j('GET', '/api/driver/open-requests', null, drv);
  const openReq = r.data.requests.find(x => x.id === reqId);
  ok('request visible with route info', openReq?.from?.name.includes('Noah') && openReq?.to?.name.includes('Skylight'));
  ok('distance from driver computed', openReq?.kmAway != null && openReq.kmAway < 5, `kmAway=${openReq?.kmAway}`);

  console.log('— driver bids; customer gets WS push —');
  const dws = await wsConnect(drv);
  const bidAmt = Math.round(openReq.estimate * 0.95);
  r = await j('POST', '/api/bids', { requestId: reqId, amount: bidAmt }, drv);
  ok('bid placed within fair window', r.data.ok, JSON.stringify(r.data));
  await wait(300);
  ok('customer WS notified of bid', caws.msgs.some(m => m.type === 'bid:new' && m.requestId === reqId));

  console.log('— customer accepts; driver reads won-ride with routes —');
  const bids = (await j('GET', '/api/rides/active', null, custA)).data.bids;
  r = await j('POST', '/api/rides/accept', { bidId: bids[0].id }, custA);
  ok('accepted with PIN + driver info', r.data.ok && r.data.pin?.length === 4 && r.data.driver?.name === 'Kebede Wolde');
  r = await j('GET', '/api/driver/won-ride', null, drv);
  const won = r.data.trip;
  ok('won ride has from/to coordinates', won?.from?.lat === 9.033 && won?.to?.name === 'Skylight Hotel');
  ok('won ride has route options with recommendation', Array.isArray(won?.routes) && won.routes.some(o => o.recommended === 1), JSON.stringify(won?.routes?.length));

  console.log('— live tracking: driver posts position, customer WS gets it —');
  r = await j('POST', '/api/driver/location', { lat: 9.028, lng: 38.795 }, drv);
  ok('driver location accepted', r.data.ok);
  await wait(300);
  const locMsg = caws.msgs.find(m => m.type === 'driver:location');
  ok('customer WS received live driver position', locMsg?.lat === 9.028 && locMsg?.lng === 38.795, JSON.stringify(caws.msgs.map(m => m.type)));
  r = await j('GET', '/api/rides/active', null, custA);
  ok('customer sees driver position on trip', r.data.trip?.driver?.lat === 9.028);

  console.log('— driver completes; customer rates —');
  r = await j('POST', '/api/driver/complete-trip', {}, drv);
  ok('trip completed', r.data.ok);
  const tripRows = (await j('GET', '/api/admin/trips', null, adm)).data.trips;
  const trip = tripRows.find(t => t.request_id === reqId);
  r = await j('POST', '/api/trips/rate', { tripId: trip.id, stars: 5, by: 'customer' }, custA);
  ok('rated 5 stars', r.data.ok);

  console.log('— admin sees map-based data —');
  const reqRows = (await j('GET', '/api/admin/requests', null, adm)).data.requests;
  const reqRow = reqRows.find(x => x.id === reqId);
  ok('admin sees from/to names', reqRow?.fromName?.includes('Noah') && reqRow?.toName?.includes('Skylight'));

  console.log('— security checks —');
  r = await j('GET', '/api/admin/overview', null, custA);
  ok('customer cannot call admin API', r.status === 403);
  r = await j('POST', '/api/rides', { from: NOAH, to: SKYLIGHT, category: 'economy' }, drv);
  ok('driver cannot create ride request', r.status === 403);

  /* ============ v5: car categories + dynamic fare + driver-only pricing ============ */
  console.log('— categories & dynamic fare —');
  r = await j('GET', '/api/categories');
  ok('5 car categories served', r.data.categories?.length === 5 && r.data.categories.map(c => c.key).join() === 'feres,basic,economy,comfort,luxury');
  r = await j('POST', '/api/estimate', { from: NOAH, to: SKYLIGHT });
  const pc = r.data.perCategory || {};
  ok('estimate prices every category', ['feres', 'basic', 'economy', 'comfort', 'luxury'].every(k => pc[k]?.estimate > 0));
  ok('category ladder is ordered (feres < basic < economy < comfort < luxury)',
     pc.feres.estimate < pc.basic.estimate && pc.basic.estimate < pc.economy.estimate
     && pc.economy.estimate < pc.comfort.estimate && pc.comfort.estimate < pc.luxury.estimate,
     JSON.stringify({ f: pc.feres.estimate, b: pc.basic.estimate, e: pc.economy.estimate, c: pc.comfort.estimate, l: pc.luxury.estimate }));
  ok('fare breakdown explains factors', pc.economy.breakdown?.factors != null && pc.economy.breakdown.perKm > 0);

  console.log('— category gating: customer offers nothing, wrong-category drivers see/bid nothing —');
  r = await j('POST', '/api/rides', { from: NOAH, to: SKYLIGHT, offer: 500 }, custA);
  ok('ride without category is rejected', r.status === 400, JSON.stringify(r.data));
  const catReq = await j('POST', '/api/rides', { from: NOAH, to: SKYLIGHT, category: 'luxury' }, custA);
  ok('luxury ride accepted', catReq.data.requestId > 0 && catReq.data.estimate > catReq.data.estimate * 0, JSON.stringify(catReq.data.estimate));
  ok('luxury estimate is higher than economy\'s', catReq.data.estimate > pc.economy.estimate);
  await j('POST', '/api/rides/cancel', {}, custA); // clear for the flow below

  /* ============ v4: geofence + admin dispatch ============ */
  console.log('— geofence: driver 15 km away never sees the request —');
  r = await j('GET', '/api/settings');
  ok('public settings expose geofence radius', r.data.geofenceKm === 5, JSON.stringify(r.data));

  const r2 = await j('POST', '/api/rides', { from: NOAH, to: SKYLIGHT, category: 'economy' }, custA);
  const reqId2 = r2.data.requestId;
  ok('second ride created with radius field', r2.data.radius === 5);

  /* move driver ~15 km north of the pick-up */
  r = await j('POST', '/api/driver/location', { lat: 9.168, lng: 38.804 }, drv);
  ok('driver moved 15 km away', r.data.ok === true);
  r = await j('GET', '/api/driver/open-requests', null, drv);
  const seen15 = (r.data.requests || []).find(x => x.id === reqId2);
  ok('15 km driver does NOT see the request', !seen15, JSON.stringify(seen15));
  r = await j('POST', '/api/bids', { requestId: reqId2, amount: Math.round(r2.data.estimate) }, drv);
  ok('15 km driver bid is rejected', r.status === 403, JSON.stringify(r.data));

  /* back in range */
  r = await j('POST', '/api/driver/location', { lat: 9.031, lng: 38.801 }, drv);
  r = await j('GET', '/api/driver/open-requests', null, drv);
  const seen2km = (r.data.requests || []).find(x => x.id === reqId2);
  ok('in-range driver sees the request with haversine distance', !!seen2km && seen2km.kmAway <= 5, JSON.stringify(seen2km?.kmAway));

  console.log('— bid fair-window enforcement —');
  // driver in range; a wild bid outside ±35% of the system estimate is rejected
  const wild = Math.round(r2.data.estimate * 2);
  r = await j('POST', '/api/bids', { requestId: reqId2, amount: wild }, drv);
  ok('bid outside fair window rejected', r.status === 400 && /fair window/.test(r.data.error || ''), JSON.stringify(r.data));
  const sane = Math.round(r2.data.estimate * 0.9);
  r = await j('POST', '/api/bids', { requestId: reqId2, amount: sane }, drv);
  ok('bid inside fair window accepted', r.data.ok === true, JSON.stringify(r.data));

  console.log('— geofence: no-drivers flag + admin dispatch —');
  await j('POST', '/api/rides/cancel', {}, custA); // clear the request, make a fresh one with driver out of range
  r = await j('POST', '/api/driver/location', { lat: 9.168, lng: 38.804 }, drv);
  const r3 = await j('POST', '/api/rides', { from: NOAH, to: SKYLIGHT, category: 'economy' }, custA);
  ok('noDrivers flagged when nobody is in range', r3.data.noDrivers === true, JSON.stringify({ noDrivers: r3.data.noDrivers }));
  const reqId3 = r3.data.requestId;

  /* admin sees the request + candidates with real distances */
  r = await j('GET', '/api/admin/requests', null, adm);
  const row3 = r.data.requests.find(x => x.id === reqId3);
  ok('admin request lists candidate distances', row3?.candidates?.length > 0 && row3.candidates[0].kmAway > 5, JSON.stringify(row3?.candidates?.[0]));
  ok('admin no-driver alert set', row3?.noDrivers === true);

  /* admin dispatches the nearest (out-of-range) driver manually */
  r = await j('POST', '/api/admin/dispatch', { requestId: reqId3, driverId: row3.candidates[0].id, fare: 500 }, adm);
  ok('admin dispatch succeeds with PIN + driver', r.data.ok === true && r.data.pin && r.data.driver?.name, JSON.stringify(r.data));
  ok('dispatched trip flagged as admin-assigned', r.data.fare === 500);

  /* customer sees the matched (dispatched) trip */
  r = await j('GET', '/api/rides/active', null, custA);
  ok('customer sees dispatched trip + driver', r.data.trip?.driver?.name && r.data.trip?.pin, JSON.stringify(r.data.trip?.driver));

  /* admin geofence setting round-trip */
  r = await j('POST', '/api/admin/geofence', { geofenceKm: 8 }, adm);
  ok('admin sets geofence 8 km', r.data.ok === true);
  r = await j('GET', '/api/settings');
  ok('apps read updated geofence', r.data.geofenceKm === 8);
  r = await j('POST', '/api/admin/geofence', { geofenceKm: 0 }, adm);
  ok('geofence below 1 km rejected', r.status === 400);
  await j('POST', '/api/admin/geofence', { geofenceKm: 5 }, adm);

  caws.ws.close(); dws.ws.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(2); });
