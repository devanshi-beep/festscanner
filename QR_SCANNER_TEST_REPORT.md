# FEST CHECK-IN — QR Scanner Root Cause Analysis, Fix & Test Report

**Status:** Fixed and verified. Both **`HELLO123`** test QR codes and **real application-generated Ed25519 QR tickets** were detected from live `<video>` camera frames, verified against the backend, checked for duplicates, and tested with offline scan + sync.

---

## 1. Root Cause Analysis (Why Camera Preview Worked But QR Detection Failed)

Inspecting [VolunteerScannerPage.jsx](file:///c:/Users/devan/Desktop/festscanner/client/src/pages/VolunteerScannerPage.jsx), `html5-qrcode/esm/html5-qrcode.js`, `html5-qrcode/esm/code-decoder.js`, `html5-qrcode/esm/zxing-html5-qrcode-decoder.js`, and [QRPlaceholder.jsx](file:///c:/Users/devan/Desktop/festscanner/client/src/components/tickets/QRPlaceholder.jsx) revealed four concrete causes:

1. **CSS Overrides Broke `html5-qrcode` Frame Cropping (`object-cover` vs `clientWidth`/`clientHeight`)**
   - `VolunteerScannerPage.jsx` applied `[&_video]:!h-full [&_video]:!w-full [&_video]:!object-cover [&_#qr-shaded-region]:!hidden` over `#fest-qr-reader`.
   - `html5-qrcode` computes frame source crops via `widthRatio = videoElement.videoWidth / videoElement.clientWidth` and `heightRatio = videoElement.videoHeight / videoElement.clientHeight` (`html5-qrcode.js` lines 567–576). Forcing `<video>` into fixed container dimensions with `object-cover` mismatched rendered aspect ratios and distorted/offset the cropped pixels sent to the decoder canvas.
2. **Small `qrbox` Downscaling & Aggressive Cropping**
   - Configuring `qrbox` (`180–280px`) caused `html5-qrcode` to copy the video into a tiny CSS-pixel canvas (`qrRegion.width × qrRegion.height`), discarding HD camera resolution needed for dense Ed25519 QR tokens (`~150+` chars) and clipping QR finder patterns unless positioned tightly.
3. **Suboptimal Decoder Alternation & Disabled Hard Mode**
   - `Html5QrcodeShim.getDecoder()` (`code-decoder.js` lines 101–111) alternated between native `BarcodeDetector` and `ZXing` across frames instead of cascading cleanly, and `ZXingHtml5QrcodeDecoder` ran with `TRY_HARDER: false` across 17 barcode formats.
4. **Camera Constraints, Pre-Permission Enumeration & QR Quiet Zone**
   - Requesting `{ facingMode: 'environment' }` on laptops without HD constraints or IR/virtual camera filtering risked choosing low-res or non-RGB cameras; pre-permission `enumerateDevices()` returns blank labels on iOS Safari / Android Chrome without post-grant sync; and [QRPlaceholder.jsx](file:///c:/Users/devan/Desktop/festscanner/client/src/components/tickets/QRPlaceholder.jsx) (`margin: 2`) / [pdfService.js](file:///c:/Users/devan/Desktop/festscanner/server/src/services/pdfService.js) (`margin: 1`) used narrow QR quiet zones under the standard 4-module quiet zone.

---

## 2. Implemented Changes

- **[liveQrScanner.js](file:///c:/Users/devan/Desktop/festscanner/client/src/services/liveQrScanner.js)** *(new)*
  - `isMobileDevice()`, `listVideoCameras()`, `pickDefaultCameraId()`: Prefers rear/environment cameras on mobile (filtering out ultra-wide/macro/depth lenses when standard rear is available) and prefers real RGB webcams on laptops (avoiding Windows Hello IR / virtual cameras), letting the browser pick cleanly when labels are hidden prior to permission grant.
  - `openCameraStream()`: Progressive `getUserMedia` constraint fallback chain (`1280x720` ideal -> basic deviceId -> `facingMode: { ideal: 'environment' }` / laptop default -> `{ video: true }`) plus non-fatal `applyConstraints` for `focusMode: 'continuous'`, `exposureMode: 'continuous'`, and `whiteBalanceMode: 'continuous'`, plus torch capability detection.
  - `stopCameraStream()`: Stops all active tracks cleanly, pauses/detaches `video.srcObject`, and allows clean Stop/Restart/Switch without refreshing.
  - `startVideoQrDecodeLoop()` & `decodeQrFromCanvas()`: Continuous multi-pass QR detection directly from native `video.videoWidth × video.videoHeight` pixels (zero CSS `object-cover` distortion):
    1. **Pass 1:** Zero-copy native `window.BarcodeDetector({ formats: ['qr_code'] })` on `<video>` (Chrome/Edge desktop & Android).
    2. **Pass 2:** Full-frame `jsQR` decode (`inversionAttempts: 'attemptBoth'`) for iOS Safari / Firefox / fallback.
    3. **Pass 3:** Center native-pixel ROI crop (72% min edge) + contrast stretching for screen glare / low-light events.
    4. **Pass 4:** Horizontal mirror flip pass on alternating frames for flipped laptop webcams.
- **[VolunteerScannerPage.jsx](file:///c:/Users/devan/Desktop/festscanner/client/src/pages/VolunteerScannerPage.jsx)**
  - Replaced `Html5Qrcode` DOM injection with a clean `<video ref={videoRef} playsInline muted autoPlay className="h-full w-full object-cover" />` driven by `liveQrScanner.js`.
  - Preserved all existing volunteer controls, online/offline mode, IndexedDB preparation & sync, manual lookup, torch toggle, sound/haptics (`navigator.userActivation.hasBeenActive` guarded), duplicate-scan cooldown (`2800ms`) + `inFlightRef` lock, and added a live detection status bar (`Camera Idle`, `Initializing Camera...`, `Scanning Live Frames (W×H)`, `QR Detected — Verifying...`, and `Last: <snippet>`) plus `devicechange` handling and camera switching.
- **[QRPlaceholder.jsx](file:///c:/Users/devan/Desktop/festscanner/client/src/components/tickets/QRPlaceholder.jsx) & [pdfService.js](file:///c:/Users/devan/Desktop/festscanner/server/src/services/pdfService.js)**
  - Updated QR generation to `margin: 4` (4-module quiet zone), `#000000` on `#FFFFFF`, higher dimensions, and `imageRendering: 'pixelated'` on ticket UI images.
- **[client/package.json](file:///c:/Users/devan/Desktop/festscanner/client/package.json)**
  - Added `jsqr` dependency.

---

## 3. Executed Tests & Observed Results

### A. Live Chrome Camera Detection Tests (Headless Chrome CDP + Real `.y4m` Webcam Capture)
Executed via `verify_live_camera_qr_cdp.mjs` using Chrome `--use-fake-ui-for-media-stream --use-fake-device-for-media-stream --use-file-for-fake-video-capture=...` against Express (`:5000`), Vite (`:5173`), and MongoDB:

| Test | Scenario | Observed Result | Status |
| :--- | :--- | :--- | :--- |
| **Test 1** | `1280×720` live webcam stream showing **`HELLO123`** QR + Stop/Restart | Decoded `HELLO123` (`Last: HELLO123`), rejected by backend as `INVALID TICKET`, stopped tracks (`0` left), restarted `Scanning Live Frames` | **PASSED** |
| **Test 2** | **Mirrored & low-contrast** `640×480` webcam stream showing **`HELLO123`** QR | Decoded `HELLO123` (`Last: HELLO123`) and returned `INVALID TICKET` cleanly | **PASSED** |
| **Test 3** | **Real application-generated Ed25519 signed QR ticket** (`1280×720` webcam) + Restart duplicate check | Decoded full `qrToken`, backend verified Ed25519 signature & event/gate -> **`ENTRY APPROVED`** (`Camera Guest One`, `TKT-...`); after restart cooldown, second scan rejected as **`ALREADY CHECKED IN`** | **PASSED** |
| **Test 4** | **Offline camera scan** of real Ed25519 Ticket #2 + reconnect auto-sync | Decoded Ticket #2 offline -> **`PROVISIONAL OFFLINE ENTRY`**, switched back Online -> foreground sync completed cleanly (`Retry Sync (0)`, `SYNCHRONIZED 1`, `CONFLICTS 0`) | **PASSED** |
| **Test 5** | **Mobile viewport (`390×844`, touch enabled) with `window.BarcodeDetector` deleted** (simulating iPhone Safari / Firefox `jsQR`-only path) | Decoded real Ed25519 Ticket #3 via `jsQR` pipeline -> **`ENTRY APPROVED`** (`Mobile Safari Guest`) | **PASSED** |

- **Console Errors / HTTP 500s across all 5 live browser runs:** `0` console errors, `0` HTTP 500s. Ephemeral QA database records cleaned up after run.

### B. Full Automated Backend & Build Suites (Executed After Final Code Edits)
- **`npm --prefix server test`:** **5 / 5 passed** (`fail: 0`).
- **`npm --prefix server run test:integration`:** **11 / 11 suites passed** (`fail: 0`, including Ed25519 signature validation, concurrency, offline sync, organizer credentials, and OTP password recovery).
- **`npm --prefix client run build`:** **Passed** (`2064 modules transformed`, built in `16.03s`).

---

## 4. Real Hardware Verification Remaining

Automated Chrome tests verified live WebRTC `<video>` decoding with real `YUV4MPEG2` camera captures (including mirrored/low-contrast webcam frames and `BarcodeDetector`-disabled mobile viewport testing), while **physical hardware optics and OS browser permissions** must be tested directly on your devices:
1. **Laptop Chrome / Edge:** Open `/volunteer/login`, start scanner, test a **`HELLO123`** QR (confirm `Last: HELLO123` + `INVALID TICKET`), then scan a real attendee ticket (confirm `ENTRY APPROVED` + second scan `ALREADY CHECKED IN`).
2. **Android Chrome & iPhone Safari (over HTTPS in production or local tunnel):** Confirm automatic rear camera selection, camera switcher if multiple lenses exist, autofocus on close-range tickets, torch (Android Chrome where supported), and Stop/Restart without refreshing.
