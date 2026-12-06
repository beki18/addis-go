# Addis Go 🚕

**Bid-based ride-hailing for Addis Ababa.**

Addis Go is a ride-hailing app for Addis Ababa built around one idea: **the price is a negotiation, not a fixed rate.**

A customer says where they want to go (e.g. Bole → Megenagna), the system shows a fare estimate (e.g. 500 ETB), and then — unlike Uber or Feres — the customer can **offer their own price, above or below the estimate**. Nearby drivers see that offer and **bid** for the trip: one driver counters with 700 ETB, another with 750 ETB, another undercuts at 470 ETB. The customer sees each driver's rating, car, plate number and pickup time, and **accepts the bid they like**.

Inspired by the inDrive model, adapted for Addis Ababa: cash, Telebirr and CBE Birr payments, local landmarks as destinations, and real city traffic conditions.

---

## Current status: interactive prototype (Milestone 1)

The repo currently contains a fully working, self-contained front-end prototype in [`index.html`](index.html) — a single file with no build step, no dependencies, and no server. It implements the complete two-sided bidding flow with simulated data and drivers.

### What works in the prototype

| Feature | Detail |
| --- | --- |
| **Customer app** | Pick-up & destination from 16 real Addis locations (Bole Medhanialem, Megenagna, Piassa, Merkato, CMC, Ayat, Saris, Kality…) |
| **System estimate** | Distance-based fare estimate (e.g. Bole → Megenagna ≈ 5.2 km → 500 ETB) with trip time |
| **Customer offer above/below** | Slider + quick chips (±50, ±100) to offer more or less than the estimate, with live feedback on what it means (faster pickup vs. drivers may counter) |
| **Driver bids** | 4 simulated drivers bid around the customer's offer — some above, some below — with name, star rating, trip count, car model, plate, verification badge and pickup ETA |
| **Accept a bid** | Customer taps accept on the driver they choose (lowest bid highlighted) |
| **Ride lifecycle** | PIN handoff at pickup → in-ride progress → arrival → trip summary → star rating |
| **Driver app** | Incoming request card (customer offer vs. system estimate, passenger name/rating), bid input with quick chips, **competing bids feed live**, win/lose outcome screens |
| **Payments** | Cash / Telebirr / CBE Birr simulated |
| **Responsive** | Works on phone (375px), tablet and desktop |

### Try it

1. Download [`index.html`](index.html) (or clone the repo).
2. Open it in any browser — that's it, no install or build.
3. **Customer flow:** set route → move the offer slider below/above the estimate → *Send offer* → watch bids arrive → accept one.
4. **Driver flow:** switch to the *Driver app* tab → *Simulate an incoming request* → place your bid → watch other drivers bid against you → see if you win or lose.

### Project layout

```
addis-go/
├── index.html               # Interactive prototype (customer + driver apps)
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

The prototype is Milestone 1. The roadmap in [`docs/ROADMAP.md`](docs/ROADMAP.md) takes the project to a real product:

- **M2 — Backend:** user accounts, real requests stored in a database, WebSocket live bidding
- **M3 — GPS & maps:** real device location, route distance via a maps API, live driver tracking
- **M4 — Payments & trust:** Telebirr/CBE Birr integration, verified drivers, ratings history
- **M5 — Launch in Addis:** driver onboarding, local dispatch zones, Amharic UI

## Contributing

Issues and pull requests are welcome. For the bigger design decisions, read [`docs/PRODUCT_SPEC.md`](docs/PRODUCT_SPEC.md) first.

## License

MIT — do what you like, attribution appreciated.
