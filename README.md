# Addis Go 🚕

**Bid-based ride-hailing for Addis Ababa.**

Addis Go is a ride-hailing platform for Addis Ababa built around one idea: **the price is a negotiation, not a fixed rate.**

A customer says where they want to go (e.g. Bole → Megenagna), the system shows a fare estimate (e.g. 500 ETB), and then — unlike Uber or Feres — the customer can **offer their own price, above or below the estimate**. Nearby drivers see that offer and **bid** for the trip: one driver counters with 700 ETB, another with 750 ETB, another undercuts at 470 ETB. The customer sees each driver's rating, car, plate number and pickup time, and **accepts the bid they like**.

Inspired by the inDrive model, adapted for Addis Ababa: cash, Telebirr and CBE Birr payments, local landmarks as destinations, and real city traffic conditions. Drivers pay a **subscription** (1/3/6 months) instead of per-trip commission and keep 100% of every fare.

---

## Current status: full platform demo (Milestone 1.5)

The repo contains a fully working, self-contained front-end in [`index.html`](index.html) — a single file, no build step, no dependencies, no server (data persists in browser localStorage). It implements the **whole system**: customer app, driver app and the admin/support console, with realistic flows end to end.

### The three apps

**1. Customer app**
- Registration by **phone number + OTP**, name, and Fayda (12-digit national ID) — requested, not blocking
- Ride flow: route (16 real Addis locations) → estimate → offer above/below → live driver bids (rating, car, plate, pickup ETA) → accept → PIN handoff → ride → rating
- **Support**: raise a ticket and see the admin's reply

**2. Driver app**
- Full **onboarding wizard**: phone + OTP → identity (**Fayda mandatory**) → license number + photo → vehicle (plate, photos, walk-around video)
- **AI vehicle check**: detects make, model, color from photos with a confidence score, checks plate match; low confidence → admin manual review, mismatch → rejected
- **Subscription**: 1 / 3 / 6-month plans (prices set by admin), keep 100% of fares
- After admin approval: go online, see live requests, bid, compete with other bids, won-ride screen with PIN and fare

**3. Admin / Support console** (demo password: `admin`)
- Overview KPIs (customers, drivers, verified, requests, trips, tickets, subscription revenue)
- **Verification queue** with all submitted documents + AI result: approve / reject
- Subscriptions list (plan, paid, expiry), requests monitor (offers, bids, status), trips log
- **Support inbox**: reply to customer tickets
- **Plan price settings** — change 1/3/6-month prices anytime; fare estimate tuning (base + per-km)

### Try the full flow (5 minutes)

1. Open `index.html` in any browser (or [GitHub Pages](#) once enabled).
2. **Customer tab**: sign up (`+251…` phone → demo OTP shown in a dialog) → send an offer (try below the estimate).
3. **Driver tab**: register through the whole wizard (demo photos are simulated) → pick a plan → "pay".
4. **Admin tab** (password `admin`): *Verifications* → approve the driver.
5. **Driver tab**: go online → bid on the customer's open request.
6. **Customer tab**: watch the bids, **accept your real driver's bid**.
7. **Driver tab**: see the won ride + PIN → complete the ride.
8. **Admin tab**: see the trip in *Trips*, the request in *Requests*; *Support* to answer a customer ticket.

Note: OTP codes, photo/video uploads, AI detection and payments are **simulated** in this front-end demo; they mark where the real integrations go (SMS gateway, camera, vision model, Telebirr/CBE Birr) in the roadmap.

### Project layout

```
addis-go/
├── index.html               # Full platform demo (customer + driver + admin apps)
├── docs/
│   ├── PRODUCT_SPEC.md      # Product spec: concept, actors, bidding rules, screens
│   └── ROADMAP.md           # Delivery roadmap: prototype → backend → GPS → payments
└── README.md
```

---

## Concept

```text
Customer                    System                     Drivers
   │  route: Bole→Megenagna   │                           │
   │ ───────────────────────► │                           │
   │                          │ estimate: 500 ETB          │
   │  ◄────────────────────── │                           │
   │  customer offers 450 ETB │                           │
   │ ───────────────────────► │ ── broadcast request ───► │
   │                          │                           │ Abebe bids 700
   │                          │                           │ Tesfaye bids 750
   │                          │                           │ Dawit bids 470
   │  ◄──── all bids, with driver & car specs ──────────► │
   │  customer accepts Dawit (470 ETB)                    │
```

## The full plan

This demo is the front-end of the real system. The roadmap in [`docs/ROADMAP.md`](docs/ROADMAP.md) takes it to production:

- **M2 — Backend:** real accounts (OTP via SMS), requests/bids/trips in a database, WebSocket live bidding, real document storage
- **M3 — GPS & maps:** device location, route distance via a routing API, live driver tracking
- **M4 — Payments & trust:** Telebirr/CBE Birr subscription payments, real AI vision check on car photos, Fayda integration
- **M5 — Launch in Addis:** driver onboarding drives, dispatch zones, Amharic UI

## Contributing

Issues and pull requests are welcome. For the bigger design decisions, read [`docs/PRODUCT_SPEC.md`](docs/PRODUCT_SPEC.md) first.

## License

MIT — do what you like, attribution appreciated.
