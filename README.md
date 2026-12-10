# Addis Go 🚕

**Category-based ride-hailing for Addis Ababa — the system prices, drivers compete, one real backend.**

The customer picks a car category — **Feres (classic blue & white taxi), Basic, Economy, Comfort, Luxury** — and the system computes a dynamic estimate from the category's base + per-km rate, then live factors: peak hours, night, route congestion, and demand. **Drivers bid their price within ±35% of that estimate** and the customer picks the driver they like: price, rating, car. Drivers pay a **subscription (1/3/6 months)** — never a commission — and keep 100% of every fare.

## Repository layout — three separate apps + backend

Each app is its own codebase so it can be developed, released and updated independently:

| Part | What it is |
| --- | --- |
| [`backend/`](backend) | **Production Node.js backend** — REST API + WebSocket (live bids, live driver tracking) + SQLite; live map place search (OpenStreetMap/Nominatim), real road routing with traffic-aware alternatives (OSRM), JWT auth with SMS OTP, driver verification with AI vehicle check, subscriptions, trips, support tickets, admin API. 26/26 end-to-end tests pass. |
| [`apps/customer/`](apps/customer) | **Customer Flutter app** — live map, search ANY place (e.g. "Noah Green Park → Skylight Hotel") or tap the map, fare estimate + offer slider, live driver bids, accept → live trip tracking on the map (driver car moves in real time), PIN, rating. |
| [`apps/driver/`](apps/driver/) | **Driver Flutter app** — phone+OTP → registration wizard (Fayda, license, car photos, walk-around video, AI check), 1/3/6-month subscription, online toggle with GPS, incoming requests with pickup distance, bid slider, won-ride navigation map with route options (congestion + recommended route), PIN, complete. |
| [`admin-system/`](admin-system) | **Admin web app** — verification queue, subscriptions, live request monitor, trips, support inbox with replies, plan pricing. Standalone web app; served by the backend at `/` in dev. |
| [`index.html`](index.html) | interactive product demo (design reference, no server) |
| [`docs/`](docs) | [PRODUCT_SPEC](docs/PRODUCT_SPEC.md) · [ROADMAP](docs/ROADMAP.md) · [RELEASE_CHECKLIST](docs/RELEASE_CHECKLIST.md) (Play/App Store, payments, SMS, AI) · [DEPLOYMENT](docs/DEPLOYMENT.md) |

## Quick start

```bash
# backend
cd backend && npm install && npm start     # API :3000, WS /ws, admin system at /

# customer app (needs Flutter SDK)
cd apps/customer && flutter pub get && flutter run

# driver app (needs Flutter SDK)
cd apps/driver && flutter pub get && flutter run

# end-to-end test (with server running, fresh DB)
cd backend/test && node e2e.mjs           # 26 assertions (map rides + live tracking)
```

Admin system dev login: phone `900000`, password `admin` (change in production via `ADMIN_PASSWORD`).

## Map & routing (how "choose from the map" works)

- The customer types any place ("Noah Green Park", "Skylight Hotel") or taps the map — the backend searches **OpenStreetMap/Nominatim** (real data for Addis) merged with locally known places, so even spots missing from OSM resolve.
- Every ride is between **arbitrary coordinates**, not a fixed list.
- The backend computes **real road routes** (OSRM) and returns 2–3 **route options** with distance, minutes and a congestion factor (Addis peak hours 07–09 & 17–19); the best option is flagged **recommended** — the driver app shows "congested — consider another route" when a road is jammed.
- While a trip is active, the driver app streams its GPS position; the customer app **tracks the car live on the map** over WebSocket.

## Business rules implemented

- Customers register with **phone + OTP**; Fayda requested, not blocking
- Drivers register with **Fayda (mandatory)** + license + plate + car photos + video; an **AI vehicle check** (make/model/color + plate match) routes to auto-pass / manual review / reject; an **admin approves** every driver
- Drivers must hold an **active subscription** (1/3/6 months, prices admin-editable) to go online
- Customer **offers a fare** (any value ≥ 50 ETB); drivers **bid**; everyone sees the lowest bid; customer **accepts** one bid → trip created with a 4-digit **pickup PIN**
- Payment methods: cash / telebirr / CBE Birr (recorded per ride)
- Two-way ratings after each completed trip; support tickets with admin replies

## Going to production

Read [`docs/RELEASE_CHECKLIST.md`](docs/RELEASE_CHECKLIST.md) — it walks through hosting, SMS gateway, real AI vision, telebirr/CBE merchant payment, Play Store ($25) and App Store ($99) submission, and the legal pre-launch steps for Addis Ababa.

## License

MIT.
