# Addis Go — Release Checklist (Play Store + App Store)

This is the exact path from this repo to a published app. Items marked **[YOU]** need your accounts, money or documents; **[DEV]** is code work that can be done in this repo.

## 1. Backend hosting [YOU]+[DEV]

- [ ] Rent a VPS (e.g. Hetzner/DigitalOcean ~$6/mo, or an Ethiopian host) with Ubuntu 24.04
- [ ] Point a domain at it (e.g. `api.addisgo.et`) — buy domain [YOU]
- [ ] Deploy: `git clone` this repo → `cd server && npm ci && npm start` behind nginx + TLS (Let's Encrypt)
- [ ] Set production env vars: `JWT_SECRET` (random 64 chars), `ADMIN_PASSWORD` (strong), `NODE_ENV=production` (hides OTP codes from API responses)
- [ ] Run `pm2 start src/index.js` so it survives reboots
- [ ] Backup the SQLite file (`server/data/addisgo.db`) daily; when traffic grows, migrate to PostgreSQL (schema in `src/db.js` is plain SQL, portable)

## 2. SMS OTP [YOU]

- [ ] Open an Ethio Telecom / telebirr business SMS account, or use Africa's Talking / Twilio for Ethiopia (+251 routes)
- [ ] Put the gateway call into `server/src/auth.js → sendSMS()` (one function — everything else already works)
- [ ] Until this is done, the API returns `devCode` so you can test on real phones

## 3. Real vehicle AI check [DEV]

The plug-point is `server/src/routes/api.js → aiVehicleCheck()`. Options (cheapest first):

- [ ] **Option A (free, good):** TensorFlow.js or a Python micro-service with a fine-tuned YOLO/MobileNet: detect plate text (OpenALPR / Tesseract on the plate region) + car make/color classifier, return JSON with confidence. The API already stores the result and routes pass/review/fail.
- [ ] **Option B:** Google Cloud Vision API (~$1.50/1000 images) — OCR + label detection, ~15 ETB per driver, one-time per registration. Good enough.
- [ ] Keep the admin manual-review queue (already built) — AI confidence < 80% goes there automatically.

## 4. Payments (subscription) [YOU]

- [ ] telebirr Small Merchant or CBE Birr merchant account — requires business registration (see §6)
- [ ] Flow: app shows your merchant number / payment deep-link → driver pays plan price → sends transaction ID → admin confirms in the panel (or use the telebirr API to verify automatically)
- [ ] Money to your bank account; reconcile monthly in the admin Subscriptions tab

## 5. Mobile app build & sign [YOU]+[DEV]

- [ ] Install Flutter SDK (docs.flutter.dev) on your machine
- [ ] `cd mobile && flutter pub get && flutter run` against your hosted API (set `Api.baseUrl` in `lib/services/api.dart`)
- [ ] Upload real license/car photos instead of paths when the /uploads endpoint is added [DEV]
- [ ] Android: create upload keystore: `keytool -genkey -v -keystore addisgo.keystore -alias addisgo` → `flutter build apk --release` (or appbundle for Play)
- [ ] iOS: Mac + Xcode required → `flutter build ipa` [YOU] — without a Mac you can use Codemagic CI (~$0.10/min) to build the IPA in the cloud

## 6. Company & legal [YOU]

- [ ] Register the business (single proprietorship at kebele/woreda trade office; ~ETB few hundred)
- [ ] Open a bank account (CBE/Commercial Bank) for the merchant payments
- [ ] **Transport Bureau:** confirm the current ride-hailing directive — plate type requirements for app-based taxis, driver license class, annual inspection. This is the biggest legal risk; do it BEFORE spending on ads.

## 7. Play Store submission [YOU]

- [ ] Google Play developer account: $25 one-time — console.developers.google.com
- [ ] App listing: name "Addis Go", screenshots (5–8), description (Amharic + English), privacy policy URL (required — host a simple page on your VPS)
- [ ] Fill Data Safety form: collects phone number, name, location — declare honestly
- [ ] Upload `app-release.aab`, submit for review (typically 3–7 days for new accounts)

## 8. App Store submission [YOU]

- [ ] Apple Developer: $99/year — developer.apple.com
- [ ] Same listing needs: privacy policy, App Privacy answers, screenshots for 6.7"/6.1"/5.5"
- [ ] Apple review is stricter: demo account credentials for the reviewer (create a customer + admin test account), and explain the bidding model in the review notes
- [ ] Upload via Transporter from a Mac, or Codemagic's App Store upload

## 9. Before launch (soft launch)

- [ ] 5–10 real drivers registered and approved through the admin panel
- [ ] One Addis zone (Bole/Megenagna) with known pickup landmarks
- [ ] You personally test 20 real rides with two phones + cash payments
- [ ] Support phone/Telegram channel advertised in-app (Support screen is already in the app)

## Realistic budget to first release

| Item | Cost |
| --- | --- |
| VPS 12 months | ~$70 |
| Domain .et or .com | ~$10–50/yr |
| SMS OTP (1000 customers) | ~$10–30 |
| Play Store (one-time) | $25 |
| App Store (yearly) | $99 |
| Business registration | ~ETB 500–2000 |
| **Total** | **~$220–300 + your time** |
