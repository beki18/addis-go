# Addis Go — Release Readiness Audit

**Date: 2026-12-08 · Status of every component, checked against the actual code in this repo.**

## 1. What is DONE and tested (release-grade)

| Component | Status | Evidence |
| --- | --- | --- |
| Backend geofence (haversine, real filtering) | ✅ done | 15 new e2e assertions, 41/41 pass |
| Admin manual dispatch | ✅ done | `POST /api/admin/dispatch` + e2e test |
| Geofence setting (1–20 km, live) | ✅ done | `POST /api/admin/geofence` + `/api/settings` |
| No-driver detection + honest customer message | ✅ done | `no_drivers` flag at request creation |
| Driver GPS position + live tracking (WS) | ✅ done | 26 original e2e assertions |
| Auth (JWT + OTP flow) | ✅ done | e2e security checks |
| Place search (Nominatim + local seed) | ✅ done | e2e "ride created from map coordinates" |
| Real routing with alternatives (OSRM) | ✅ done | e2e "multiple route options" |
| Bid → accept → PIN → complete → rate | ✅ done | full trip lifecycle in e2e |
| Admin verification queue / tickets / plans | ✅ done | admin routes + e2e |
| Interactive demo apps (customer/driver/admin HTML) | ✅ live | https://beki18.github.io/addis-go/ |

## 2. Code gaps (fix before publishing the mobile apps)

| Gap | Where | Fix |
| --- | --- | --- |
| Flutter apps don't use `/api/settings` geofence yet | `apps/*/lib/services/api.dart` | Fetch `geofenceKm` at startup; show circle + "no drivers nearby" state (logic exists in the HTML demo — port it) |
| Flutter driver app has no "out of range" handling | `apps/driver/lib/screens/requests_screen.dart` | Handle 403 `out of range: X km away` → show banner, hide request |
| Driver position heartbeat | `apps/driver/lib` | Driver app must POST `/api/driver/location` every 5–10 s while online, or distance/geofence sees stale positions |
| Admin web app (backend-served) missing dispatch UI | `admin-system/` | Add dispatch panel like the HTML demo (endpoint already exists) |
| Subscription activation is manual admin confirmation | `admin-system/` | OK for launch; automate later via telebirr API |

## 3. External dependencies (things only you can do)

1. **Host the backend** — VPS ($6/mo) + domain + TLS; `pm2` + nightly SQLite backup (checklist §1).
2. **SMS OTP** — Ethio Telecom / Africa's Talking account; one function call in `backend/src/auth.js → sendSMS()` (checklist §2).
3. **Payments** — telebirr/CBE merchant account; business registration required first (checklist §4, §6).
4. **Play Store $25** + **App Store $99/yr** accounts (checklist §7–8).
5. **Transport Bureau directive** — confirm plate/driver rules for app taxis BEFORE spending on ads. Biggest legal risk.

## 4. Recommended release order

1. **Now (dev):** everything in section 2 — the geofence port to Flutter + dispatch UI. All backend endpoints are ready and tested.
2. **Week 1:** host backend on a VPS, point apps at it, run the 41-assertion suite against production.
3. **Week 1–2:** SMS OTP integration (or keep dev-OTP for a closed beta with 5–10 drivers).
4. **Week 2:** soft launch — one zone (Bole), drivers you personally approve, cash only, you drive 20 test rides.
5. **Week 3+:** telebirr automation, then Play Store submission (3–7 day review), App Store after Android traction.

**Budget to first release: ~$220–300** (full table in RELEASE_CHECKLIST.md).

## 5. Why this order

The geofence backend work is now the strongest part of the system — it's the exact logic you demanded (driver at 15 km never sees the offer; honest "no drivers nearby"; admin dispatch fallback) and it's proven by automated tests. The Flutter port is mechanical: same JSON contract the HTML demos already use. Everything else that remains is accounts, money, and paperwork — not code.
