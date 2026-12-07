# Addis Go — Product Specification

**Version:** 0.1 (prototype stage) · **Date:** 2026-12-06 · **Owner:** beki18

## 1. One-liner

Addis Go is a ride-hailing app for Addis Ababa where **the fare is negotiated**: the customer offers a price for a trip (above or below the system estimate), nearby drivers bid for the trip, and the customer picks the driver whose price, rating and car they prefer.

## 2. Problem

Existing options in Addis Ababa:

- **Ride-hailing apps (Feres, Uber-style)**: fixed or app-set fares. During rush hour or fuel-price spikes the fare jumps with no customer say; in low demand drivers simply refuse rides.
- **Taxis (blue-white Lada / minibus)**: cheap but no door-to-door comfort, no accountability, no tracking.
- **Contract taxis**: negotiated in person, but you argue at the roadside, with no information about the driver, no record of the trip, and no payment traceability.

## 3. Solution — the bidding model (inDrive-style, localized for Addis)

1. Customer enters pick-up and destination (e.g. Bole Medhanialem → Megenagna).
2. System shows an **estimate** (≈ 500 ETB for that trip).
3. Customer sends an **offer** — they can go below (450) or above (600) the estimate. Offering above improves the chance of fast pickup in peak times.
4. **Nearby drivers see the request and bid.** Driver A offers 700, driver B 750, driver C undercuts at 470 — each with their rating, trip count, car model, plate and ETA to pickup.
5. Customer **accepts one bid** (or re-offers if all bids are too high).
6. Ride happens; payment by **cash, Telebirr or CBE Birr**; both parties rate each other.

Why it fits Addis: price negotiation is already the cultural norm (contract taxis), drivers compete instead of refusing rides, and customers are not hostage to surge pricing.

## 4. Actors

| Actor | Description | Core actions |
| --- | --- | --- |
| **Customer (rider)** | Person requesting a ride | Set route, see estimate, offer price, view bids, accept, pay, rate |
| **Driver** | Verified driver with a registered car | Go online/offline, view requests, bid, win/lose trips, complete trips, get rated |
| **Admin (future)** | Operator staff | Verify drivers/cars, resolve disputes, tune fare estimate model, zones |
| **System** | Backend logic | Fare estimate, request broadcast radius, bid list, matching, PIN, trip records |

## 5. Core rules (v0.1, as implemented in the prototype)

### 5.1 Fare estimate
- `estimate = base 130 ETB + 72 ETB × km (road distance)`, rounded to the nearest 10 ETB.
- Road distance ≈ straight-line distance × 1.35 city road factor; average city speed 22 km/h for ETA.
- *Placeholder tariffs for the prototype; to be calibrated with real Addis data in M2.*

### 5.2 Customer offer
- Any offer ≥ 50 ETB is allowed — above or below the estimate.
- Below estimate: driver bids will usually land above the customer's offer (e.g. offer 450 → bids 470–680); customer still may get a better final price.
- Above estimate: faster pickup in peak hours; bids tend to sit near the offer.

### 5.3 Driver bids
- Each driver submits one bid per request; a bid can be changed/withdrawn before acceptance (in the prototype: single bid).
- The bid list is open: drivers see competing bids (and the lowest), which pushes prices down.
- Verification badge (✓), rating, trip count, car and plate shown per bid.

### 5.4 Matching (accept)
- The customer accepts exactly one bid; all other bids are released.
- Matching closes when the request times out (prototype: all bots bid + a short window).
- Acceptance creates a trip: agreed fare, pickup PIN (4 digits shown to customer, required by driver at pickup).

### 5.5 Trip lifecycle
`OFFERED → BIDDING → MATCHED (driver en route) → RIDING → COMPLETED → RATED`
Cancel allowed while MATCHED (with a small future penalty rule); PIN prevents wrong-passenger pickups.

### 5.6 Payments
Cash first (dominant in Addis), Telebirr and CBE Birr as digital rails. No surge multiplier ever — the market (bids) sets the price.

## 6. Screens (prototype implements all of these)

**Customer app:** Route picker (16 Addis locations) · Estimate + offer screen (slider, ±50/±100 chips, above/below tags) · Bidding screen (live bids, lowest highlighted, accept) · Matched screen (driver card, PIN, ETA) · In-ride screen (progress) · Summary + rating.

**Driver app:** Online card (identity, car, rating) · Incoming request (offer vs. estimate, passenger info) · Bid screen (amount + quick chips) · Waiting screen (all competing bids, lowest flag) · Won screen (fare, earnings, PIN, pickup details) / Lost screen (winning bid shown) · Back online.

## 7. Non-goals for v0.1
No real GPS, no accounts, no real payments, no map tiles, no Amharic, no multi-stop, no scheduled rides.

## 8. Open questions
1. Should drivers see the customer's offer before bidding, or bid blind? (current: see it)
2. Minimum driver rating to stay on the platform (e.g. 4.0)?
3. Commission model: per-trip fee vs. subscription for drivers?
4. How to verify drivers: driving license + vehicle inspection ("የተሻሻለ ታክሲ") + kebele ID?
5. Estimate calibration: crowd-sourced per-zone multipliers for rain/traffic days?
