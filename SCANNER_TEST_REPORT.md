# FEST CHECK-IN — QR Scanner & Registration Verification Report

**Report Date:** 2026-12-13  
**Environment Verified:** Windows / Node.js `v24.16.0` / Local MongoDB (`127.0.0.1:27017`) / Google Chrome Headless CDP (Desktop `1280x840` & Mobile `390x844` with virtual media stream `--use-fake-device-for-media-stream`)

---

## 1. Root Causes Identified

1. **Pre-permission Front Camera Lock & `aspectRatio: 1.0` Mobile Failure (`VolunteerScannerPage.jsx`):**
   - `Html5Qrcode.getCameras()` was called on mount prior to camera permission; when labels were unavailable, `list[0].id` (often the front camera on phones/laptops) was selected into `selectedCameraId`, overriding `{ facingMode: 'environment' }`.
   - Fixed `aspectRatio: 1.0` inside `html5Qr.start()` could trigger `OverconstrainedError` or crop native 4:3/16:9 mobile streams.
2. **Unmounted Stream Leak & Double-Start Race (`VolunteerScannerPage.jsx`):**
   - Missing `startingCameraRef` / `unmountedRef` guards and DOM `<video>` track cleanup allowed concurrent start calls or active tracks to persist if a user navigated away during camera permission prompts.
3. **GET Request Crash in Tenant Middleware (`tenantAuth.js` — fixed prior to final check):**
   - Real browser `fetch()` `GET` calls to `/api/checkin/history?eventId=...` lack a `Content-Type: application/json` body, leaving `req.body` `undefined`; unguarded `req.body.eventId` threw `TypeError` HTTP `500` and prevented the volunteer scanner from loading gates cleanly.
4. **Generic Result Titles & Missing Network Timeout / Cancelled State (`VolunteerScannerPage.jsx`, `checkinService.js`):**
   - Rejections collapsed under generic `"ENTRY DENIED"` instead of distinct actionable states (`ALREADY CHECKED IN`, `INVALID TICKET`, `WRONG EVENT`, `UNAUTHORIZED GATE`, `TICKET CANCELLED`, `TICKET EXPIRED`, `CONNECTION LOST — OFFLINE MODE`).
   - Online `fetch('/api/checkin/scan')` lacked an `8000ms` timeout and automatic offline-mode fallback when connectivity dropped mid-shift.
   - `verifyAndCheckInOnline` did not use `createScanLogIdempotent` for all failure paths or reject `Registration.status === 'cancelled'`, and `parseAndVerifyQrToken` expired claims returned `rejected_invalid` instead of `rejected_expired`.
5. **Duplicate `Name` Field & Static Registration Card (`RegisterPage.jsx`, `AdminDashboardPage.jsx`, `registrationController.js`):**
   - Organizer-defined custom fields labeled `"Name"` rendered redundantly alongside the core `Full Name *` field.

---

## 2. Files Modified & Created

- **Frontend:**
  - `client/src/pages/VolunteerScannerPage.jsx` — Repaired `Html5Qrcode` camera initialization (`facingMode: 'environment'` default unless an explicit rear camera label exists, responsive dynamic `qrbox`, native `BarcodeDetector` opt-in when available, `startingCameraRef`/`unmountedRef` stream guards, `<video>` track cleanup, camera refresh post-permission, **Restart** scanner control, 2800ms same-QR debounce, `8000ms` fetch abort timeout, automatic offline fallback, and explicit verification result banners).
  - `client/src/pages/RegisterPage.jsx` — Filtered out redundant Name custom fields (`isRedundantNameField`), auto-populated hidden legacy Name fields & top-level `phone` during registration, and integrated `<EventVisualBanner />`.
  - `client/src/components/events/EventVisualBanner.jsx` *(created)* — Category-aware animated event visuals (`College Fest`, `Concert`, `Workshop`, `Conference`, `Sports Event`, and neutral fallback) with `prefers-reduced-motion` support and priority for organizer-uploaded banners (`onError` graceful fallback).
  - `client/src/pages/AdminDashboardPage.jsx` — Filtered out redundant Name fields on save and added `Sports Event` category suggestion.
- **Backend:**
  - `server/src/services/checkinService.js` — Used `createScanLogIdempotent` across all online verification paths, returned `rejected_expired` (`410`) for expired QR payloads, enforced `registration.status === 'cancelled'` rejection (`403 rejected_revoked`), and added `ScanLog` fallback lookup for `previousScan` gate details.
  - `server/src/controllers/registrationController.js` — Automatically satisfied redundant legacy Name custom fields from `attendee.name` and extracted `phone` from configured phone fields.
- **Tests:**
  - `server/tests/scanner-repair.integration.test.js` *(created)* — E2E integration tests covering redundant Name tolerance, valid QR (`< 1000ms`), duplicate QR (`previousScan`), random/tampered QR rejection, cross-event QR rejection, 2-scanner concurrency, unauthorized gate rejection, cancelled registration & expired QR rejection, and offline sync timestamp preservation + conflict detection.

**Libraries:** Preserved existing dependencies (`html5-qrcode@2.3.9`, `@noble/ed25519@3.3.0`, `qrcode@1.5.4`, `framer-motion@11.15.0`); zero unnecessary packages added.

---

## 3. Automated & Browser Verification Results

### A. Server Unit Tests (`npm --prefix server test`)
- **Result:** **5 / 5 Passed** (`0` Failed) — Ed25519 signing/tampering, JWT lifecycle, MongoDB operator sanitization, RBAC checks, health endpoint.

### B. Full Backend Integration, Concurrency & Offline Suite (`npm --prefix server run test:integration`)
- **Result:** **10 / 10 Suites Passed** (`0` Failed, duration `52.53s`)
  - `auth.integration.test.js` — **PASS**
  - `dynamic-search.integration.test.js` — **PASS**
  - `phase3.integration.test.js` — **PASS**
  - `phase4.integration.test.js` — **PASS**
  - `phase5.concurrency.test.js` (2, 10, 30, 50 simultaneous online scan bursts) — **PASS** (`1` admission + `N - 1` duplicate rejections per burst)
  - `phase6.offline-realtime.test.js` — **PASS**
  - `phase7.organizer-analytics.test.js` — **PASS**
  - `phase8.qa-security-perf.test.js` — **PASS** (`[PERF] 30 sequential online QR scans -> avg=36.94ms p50=36.02ms p95=58.04ms max=62.32ms | analytics=47.72ms`)
  - `scanner-repair.integration.test.js` — **PASS**
  - `volunteer-credentials.integration.test.js` — **PASS**

### C. Frontend Production Build (`npm --prefix client run build`)
- **Result:** **PASS** (`2082` modules transformed, `dist/assets/index-BK-rne2l.css 35.84 kB`, `dist/assets/index-_8d3Y6_j.js 931.55 kB`, exit code `0`).

### D. Headless Chrome CDP Browser Verification (Desktop `1280x840` & Mobile `390x844`)
- Verified `/register` on a `College Fest` event configured with redundant `Name`, `Phone`, and `Adm no`: confirmed `FULL NAME *` rendered **only once**, animated `College Fest` SVG banner rendered with zero console errors, registration persisted `Kavya Nair`, and QR ticket rendered cleanly on `/ticket`.
- Verified `/volunteer/login` -> `/volunteer/scanner`:
  - **Camera Access (`--use-fake-device-for-media-stream`):** Confirmed **Start Scanner** initialized an active `<video>` `MediaStream` track cleanly, **Restart** restarted scanning without page reload, and **Stop Scanner** stopped video tracks cleanly.
  - **QR Verification Result Screens:** Confirmed real signed QR tokens rendered `ENTRY APPROVED`, duplicate scan rendered `ALREADY CHECKED IN`, random/invalid QR rendered `INVALID TICKET`, and cross-event QR rendered `WRONG EVENT`.
  - **Offline Mode & Sync:** Prepared offline bundle (`OFFLINE READY`), toggled `Offline`, verified provisional admission (`PROVISIONAL OFFLINE ENTRY`), verified local offline duplicate (`ALREADY CHECKED IN`), restored `Online`, and ran `Retry Sync` back to `0` pending scans.
  - **Mobile Viewport (`390x844`):** Zero horizontal overflow and zero HTTP 500 responses.

---

## 4. Physical Device Tests & Known Limitations

- **Physical Phone Testing Pending Manual Verification:** Real rear-camera hardware autofocus, torch hardware control (`applyConstraints({ advanced: [{ torch }] })`), Android Chrome camera switching, and iOS Safari HTTPS camera/PWA behavior could not be executed physically in this Windows sandbox (headless Chrome virtual media stream was used instead) and must be verified on real Android and iPhone devices over HTTPS (e.g., via `cloudflared` tunnel or deployed Vercel/Render domain).
- **Offline Cross-Device Limitation:** In **Provisional Mode**, two disconnected offline gates cannot communicate in real time, so cross-device duplicate prevention is detected and flagged for organizer review during synchronization rather than prevented before reconnect. Events requiring globally exclusive entry during outages must enable **Strict Mode**.
