# Addis Go 🚕

**Bid-based ride-hailing for Addis Ababa — real backend, real mobile apps.**

A customer offers their own fare (above or below the system estimate), nearby drivers bid for the trip, and the customer picks the driver they like: price, rating, car. Drivers pay a **subscription (1/3/6 months)** — never a commission — and keep 100% of every fare.

## Repository layout

| Part | What it is |
| --- | --- |
| [`server/`](server) | **Production Node.js backend** — REST API + WebSocket live bidding + SQLite DB + JWT auth with SMS OTP, driver verification with AI vehicle check, subscriptions, trips, support tickets, admin API. 29/29 end-to-end tests pass. |
| [`mobile/`](mobile) | **Flutter app (customer + driver in one)** — phone+OTP login, Fayda (mandatory for drivers), registration wizard with photo/video capture, bidding, live bids over WebSocket, subscription plans, ride tracking with PIN. |
| [`server/admin/`](server/admin) | **Admin/support web panel** — served by the backend: verification queue, subscriptions, live request monitor, trips, support inbox, plan pricing. |
| [`index.html`](index.html) | interactive product demo (design reference, no server) |
| [`docs/`](docs) | [PRODUCT_SPEC](docs/PRODUCT_SPEC.md) · [ROADMAP](docs/ROADMAP.md) · [RELEASE_CHECKLIST](docs/RELEASE_CHECKLIST.md) (Play/App Store, payments, SMS, AI) · [DEPLOYMENT](docs/DEPLOYMENT.md) |

## Quick start

```bash
# backend
cd server && npm install && npm start     # API :3000, admin panel at /

# mobile app (needs Flutter SDK)
cd mobile && flutter pub get && flutter run

# end-to-end test (with server running, fresh DB)
cd server/test && node e2e.mjs           # 29 assertions
```

Admin panel dev login: phone `900000`, password `admin` (change in production via `ADMIN_PASSWORD`).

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
