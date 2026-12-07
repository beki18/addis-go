# Addis Go — Deployment Guide

## What's in this repo

```
addis-go/               # THREE separate apps + backend
├── index.html          # interactive product demo (no server; design reference)
├── backend/            # REAL production backend (Node.js)
│   ├── src/
│   │   ├── index.js     # express app: REST /api, WebSocket /ws, admin at /
│   │   ├── db.js        # SQLite schema: users, drivers, subscriptions, requests,
│   │   │                #   bids, trips, tickets, otp_codes, plans, settings,
│   │   │                #   route_options (traffic-aware route per request)
│   │   ├── auth.js      # OTP issue/verify (TTL, attempt limits), JWT, role checks
│   │   ├── geo.js       # place search (Nominatim) + road routing (OSRM) +
│   │   │                #   route alternatives with congestion factor
│   │   ├── ws.js        # WebSocket fan-out: bid:new, request:*, driver:location,
│   │   │                #   trip:completed (live tracking)
│   │   ├── routes/api.js     # customer + driver + ride APIs
│   │   └── routes/admin.js  # admin APIs (verification, tickets, plans, KPIs)
│   ├── data/                # SQLite DB file lives here (gitignored)
│   ├── test/e2e.mjs         # 26-assertion end-to-end test
│   └── package.json
├── apps/customer/      # Customer Flutter app (separate app)
│   ├── pubspec.yaml
│   └── lib/screens/   # map home, place search, bids, live tracking
├── apps/driver/       # Driver Flutter app (separate app)
│   ├── pubspec.yaml
│   └── lib/screens/   # wizard, subscription, requests, navigation map
├── admin-system/       # Admin web app (separate web app; served at / in dev)
│   └── index.html
└── docs/               # spec, roadmap, release checklist
```

## Run the backend locally

```bash
cd backend
npm install
npm start            # → http://localhost:3000
```

- API: `GET /api/health`
- Admin panel: open `http://localhost:3000/` — dev login `900000` / `admin`
- OTP codes are printed in the server log and returned as `devCode` (non-production only)

## Run the mobile apps (two separate apps)

```bash
cd apps/customer
flutter pub get && flutter run     # customer app

cd apps/driver
flutter pub get && flutter run     # driver app
```

Each app's `lib/services/api.dart` has `Api.baseUrl` — the one line to change for your hosted server (emulator: `http://10.0.2.2:3000`).

## Run the automated end-to-end test

With the server running on :3000 and a fresh DB:

```bash
rm -f backend/data/addisgo.db*
cd backend/test && node e2e.mjs   # 26 assertions
```

It registers two customers and a driver over real HTTP, runs the whole
ride (offer → bid → accept → complete → rate), support tickets, admin
approval, KPIs and security checks. 29 assertions.

## Production deploy (Ubuntu VPS)

```bash
sudo apt install -y nginx
git clone <your repo> /opt/addis-go
cd /opt/addis-go/backend && npm ci
export JWT_SECRET=$(openssl rand -hex 32)
export ADMIN_PASSWORD='<strong password>'
export NODE_ENV=production
npm i -g pm2
pm2 start src/index.js --name addis-go && pm2 save && pm2 startup
```

nginx site (proxy + WebSocket upgrade + TLS via certbot):

```nginx
server {
  server_name api.addisgo.et;
  location / { proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;      # WebSocket /ws
    proxy_set_header Connection "upgrade"; }
}
```

Then `sudo certbot --nginx`.

## Environment variables

| Var | Purpose | Default |
| --- | --- | --- |
| PORT | server port | 3000 |
| JWT_SECRET | token signing — **set random in production** | dev-secret |
| ADMIN_PASSWORD | initial admin password | admin |
| NODE_ENV | `production` hides devCode from OTP responses | — |
| ADDISGO_DB | SQLite file path | backend/data/addisgo.db |
| SMS_GATEWAY | any value activates real SMS paths | none → log only |

## Key API surface

| Method & path | Who | What |
| --- | --- | --- |
| POST /api/auth/request-otp | all | send SMS code |
| POST /api/auth/verify-otp | all | verify, get JWT |
| POST /api/auth/complete-profile | new users | name + optional Fayda |
| GET /api/locations, POST /api/estimate | all | route & fare estimate |
| POST /api/rides | customer | create request (offer) |
| GET /api/rides/active | customer | open request + bids |
| POST /api/rides/accept | customer | accept a bid → trip + PIN |
| GET /api/driver/open-requests | driver (online) | requests to bid on |
| POST /api/bids | driver | place/update bid |
| GET /api/driver/won-ride, POST /api/driver/complete-trip | driver | won trip lifecycle |
| POST /api/driver/apply | customer→driver | registration + AI check |
| POST /api/driver/subscribe | driver | 1/3/6-month plan |
| POST /api/tickets, GET /api/tickets/mine | all | support |
| POST /api/admin/login + /api/admin/* | admin | verification queue, KPIs, plans, tickets |
