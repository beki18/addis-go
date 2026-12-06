# Addis Go — Delivery Roadmap

**Date:** 2026-12-06 · Each milestone ends with something usable and demoable.

## M1 — Interactive prototype ✅ (done, `index.html`)

- Self-contained HTML/JS prototype of the full two-sided bidding flow
- Customer: route (16 Addis locations), estimate, offer above/below, accept a bid, ride lifecycle, rating
- Driver: online state, incoming request, bid, compete with other bids, win/lose screens
- Simulated drivers/bids/payments; no server, no accounts

## M2 — Real backend (next)

**Goal:** two humans on two phones do one real negotiated trip.

- Stack proposal: Node.js + Express (or NestJS) with PostgreSQL; WebSocket (Socket.IO) for live bids; deployed on a small VPS
- Auth: phone number + OTP (SMS gateway, e.g. Twilio/Echo or local SMS)
- Core APIs: `POST /ride-requests`, `POST /bids`, `WS /ride-requests/:id/bids`, `POST /trips`
- Data model: users (customer/driver), vehicles, ride_requests, bids, trips, ratings
- Still no GPS: pick-up chosen from a list of landmarks

## M3 — GPS & maps

- Real device location (browser geolocation in PWA, or React Native app)
- Maps: route distance & ETA via a routing API (e.g. OpenStreetMap/OSRM or Google Maps Platform — keep cost in mind)
- Driver tracking on a live map; broadcast requests only to drivers within ~3 km of pickup
- Bid radius and "closest driver" hint for the customer

## M4 — Payments & trust

- Telebirr and CBE Birr in-app payment (deep links / merchant integration); cash stays supported
- Driver onboarding: license, plate, insurance, photo, admin verification queue
- Ratings history, 24h dispute window, fraud checks (same phone rating spam)
- Commission on digital payments only (keeps cash drivers on platform)

## M5 — Launch in Addis Ababa

- Amharic UI (prototype is English; Amharic is the home market language)
- Driver onboarding drives in key zones (Bole, Megenagna, Piassa, Merkato, CMC, Ayat)
- Fare estimate calibration from real trips; rain/peak-hour zones
- Marketing: drivers come first (no rides without cars), then customers with promo fares
- Legal: proper taxi licensing status for drivers ("አዲስ አበባ ታክሲ አገልግሎት") and any city transport regulation checks

## Suggested way of working with this repo

1. `main` branch holds the prototype (`index.html`) — works forever, no build step.
2. When M2 starts: `app/` for the frontend, `server/` for the backend, PRs into `main`.

## Immediate next tasks (pick any)

- [ ] GitHub Pages on this repo → live demo link of the prototype (`index.html` at root is already ready)
- [ ] Amharic translation of the prototype UI (dual EN/AM toggle)
- [ ] Fare calibration sheet: 20 real Addis trip prices logged by you, to replace the placeholder formula
- [ ] Backend skeleton: WebSocket echo of bids (Node + Socket.IO) with two browser tabs as two users
