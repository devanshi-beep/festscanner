# FEST CHECK-IN — Universal Event Registration, QR Ticketing & Entry Verification Platform

**FEST CHECK-IN** is a universal full-stack MERN + Socket.IO + PWA platform for dynamic event creation, Ed25519-signed QR ticketing, atomic one-time entry verification, offline-first scanning with AES-GCM local storage and conflict-aware batch synchronization, and real-time organizer analytics.

It supports any event category—including college fests, concerts, live performances, workshops, conferences, exhibitions, private gatherings, and community events—through one multi-tenant architecture.

---

## 1. Architecture & Folder Structure

```text
festscanner/
├── client/                         # React + Vite + Tailwind PWA
│   ├── public/
│   │   ├── icons/                  # PWA SVG icons (192x192, 512x512)
│   │   ├── manifest.webmanifest    # Installable PWA configuration
│   │   └── sw.js                   # Offline shell & Background Sync worker
│   ├── src/
│   │   ├── app/                    # Router, SessionContext (JWT refresh), ToastContext
│   │   ├── components/             # Layout shell, Motion primitives, EventSwitcher, QR renderer
│   │   ├── hooks/                  # useManagedEvents, useEventSocket
│   │   ├── pages/                  # Landing, Public Register, Login, Student, Volunteer Scanner, Admin
│   │   └── services/               # api.js (VITE_API_URL), offlineDb.js (IndexedDB + AES-GCM), offlineCrypto.js
│   ├── .env.example                # Client public env vars
│   └── vercel.json                 # Vercel SPA rewrites + camera security headers
├── server/                         # Node.js + Express + Mongoose + Socket.IO API
│   ├── scripts/
│   │   ├── generateKeys.js         # Generates Ed25519 signing keys & JWT secrets
│   │   ├── seedAdmin.js            # Initial organizer/admin bootstrap script
│   │   └── seedDemo.js             # Development-only sample data (never auto-runs in production)
│   ├── src/
│   │   ├── config/                 # Zod env validation, MongoDB connector, Ed25519 key loader
│   │   ├── controllers/            # Auth, Org, Event, Registration, Ticket, Gate, Volunteer, Checkin, Analytics
│   │   ├── middleware/             # auth, rbac, tenantAuth (org/event/gate/permission isolation), rateLimiter, sanitize
│   │   ├── models/                 # 9 Mongoose schemas
│   │   ├── routes/                 # Modular Express routers
│   │   ├── services/               # qrService (Ed25519), checkinService, emailService, pdfService, socketService
│   │   └── validators/             # Zod request validators
│   ├── tests/                      # Unit, integration, concurrency (2..50x), offline/realtime, analytics & QA/perf
│   └── .env.example
├── render.yaml                     # Render Web Service deployment blueprint
└── .gitignore
```

---

## 2. Database Schema Summary (MongoDB / Mongoose)

1. **`User`** — `name`, `email` (unique), `passwordHash` (`bcryptjs`), `role` (`attendee | volunteer | organizer | admin`), optional `studentId`/`department`/`year`/`phone`, `refreshTokenHash`, password reset tokens, `isActive`.
2. **`Organization`** — `name`, `slug`, `ownerId`, `members[]` (`userId`, `role`), `settings.timezone`.
3. **`Event`** — `name`, `slug`, `category`, `description`, `banner`, `organizationId`, `startTime`, `endTime`, `registrationStart`, `registrationEnd`, `capacity`, `registeredCount`, `checkedInCount`, `customFields[]`, `registrationSettings`, `ticketBranding`, `ticketConfig`, **`offlinePolicy`** (`strict | provisional`), `status` (`draft | published | ongoing | completed | cancelled | archived`).
4. **`Registration`** — `registrationId`, `eventId`, `organizationId`, `userId`, `attendee` (`name`, `email`, `externalId`, `department`, `year`, `phone`, `customResponses`), `enforceUniqueEmail`, `status`.
5. **`Ticket`** — `ticketId` (unique `TKT-XXXX-XXX`), `registrationId`, `eventId`, `organizationId`, `userId`, `crypto` (`version`, `algorithm: 'Ed25519'`, `nonce`, `payload`, `signature`), `status` (`valid | checked_in | revoked | expired`), `expiresAt`, `checkedInAt`, `checkedInBy`, `checkedInGateId`, `checkedOutAt`, `checkedOutBy`, `checkedOutGateId`, `isProvisional`.
6. **`Gate`** — `name`, `location`, `eventId`, `organizationId`, `status` (`open | paused | closed`).
7. **`VolunteerAssignment`** — `volunteerId`, `eventId`, `organizationId`, `assignedGates[]`, `permissions` (`canScan`, `canManualLookup`, `canSyncOffline`), `scansCount`, `isActive`.
8. **`ScanLog`** — `clientScanId` (partial unique idempotency index), `ticketRef`, `ticketId`, `attendeeName`, `gateName`, `eventId`, `organizationId`, `volunteerId`, `gateId`, `deviceId`, `scannedAt`, `verificationResult` (`approved | provisional | rejected_duplicate | rejected_invalid | rejected_revoked | rejected_wrong_event | rejected_expired | rejected_unauthorized_gate | conflict_duplicate | checkout`), `reason`, `syncStatus` (`online | synced | conflict`), `syncBatchId`.
9. **`SyncBatch`** — `batchId` (unique), `deviceId`, `eventId`, `organizationId`, `volunteerId`, `submittedRecords[]`, `processingStatus`, `summary`, `conflicts[]` (`ticketId`, `clientScanId`, `firstScanLogId`, `conflictingScanLogId`, `conflictCategory`, `reason`, `resolved`, `resolutionNote`, `resolvedBy`, `resolvedAt`).

---

## 3. Core REST API & Socket.IO Reference

- **Auth (`/api/auth`):** `POST /register`, `POST /register-organizer`, `POST /login`, `POST /refresh`, `POST /logout`, `GET /me`, `PATCH /me`, `POST /forgot-password`, `POST /reset-password`.
- **Organizations (`/api/organizations`):** `GET /my`, `PATCH /:organizationId`.
- **Events, Gates, Volunteers & Analytics (`/api/events`):**
  - Public: `GET /public`, `GET /public/:eventIdOrSlug`
  - Organizer Portfolio & Lifecycle: `GET /my`, `GET /overview`, `POST /`, `GET /:eventId`, `PATCH /:eventId`
  - Gates: `GET /:eventId/gates`, `POST /:eventId/gates`, `PATCH /:eventId/gates/:gateId`
  - Volunteers: `GET /:eventId/volunteers`, `POST /:eventId/volunteers`, `PATCH /:eventId/volunteers/:assignmentId`, `GET /:eventId/volunteers/:assignmentId/scans`
  - Analytics, Conflicts & Reports: `GET /:eventId/registrations`, `GET /:eventId/analytics`, `GET /:eventId/conflicts`, `PATCH /:eventId/conflicts/:batchId/:conflictId/resolve`, `GET /:eventId/reports/export` (`type`: `registrations | confirmed_attendees | attendance | rejected_scans | duplicate_attempts | conflicts | volunteer_activity`; filters: `dateFrom`, `dateTo`, `gateId`, `ticketStatus`, `attendanceStatus`)
- **Registrations & Tickets (`/api/registrations`, `/api/tickets`):** `POST /api/registrations/events/:eventId`, `GET /api/registrations/my`, `GET /api/tickets/my`, `GET /api/tickets/:id`, `GET /api/tickets/:id/pdf`, `PATCH /api/tickets/:id/revoke`.
- **Check-In, Offline Sync & Explicit Check-Out (`/api/checkin`):** `GET /public-key`, `GET /offline-bundle/:eventId`, `POST /scan`, `POST /checkout`, `POST /sync`, `GET /history` (`page`, `limit`, `gateId`, `result`, `volunteerId`).
- **Socket.IO Events:** Authenticated handshake (`auth.token`), room `join:event` / `leave:event` (verified against `Organization` / `VolunteerAssignment`), emitting `registration:created`, `scan:logged`, `ticket:checkedIn`, `ticket:checkedOut`, `conflict:detected`, `conflict:resolved`, `sync:completed`, `volunteer:activity`, and `gate:activity`.

---

## 4. Environment Configuration & Local Setup

1. Install dependencies:
   ```bash
   npm --prefix server install
   npm --prefix client install
   ```
2. Generate persistent Ed25519 QR signing keys and JWT secrets into `server/.env` (using `server/.env.example` as reference):
   ```bash
   npm --prefix server run generate:keys -- --write
   ```
3. *(Optional)* Seed an initial Admin (`SEED_ADMIN_*` in `server/.env`):
   ```bash
   npm --prefix server run seed:admin
   ```
4. Start backend (`:5000`) & frontend (`:5173`):
   ```bash
   npm --prefix server run dev
   npm --prefix client run dev
   ```

---

## 5. Production Deployment Guide (MongoDB Atlas + Render + Vercel)

1. **MongoDB Atlas:** Create an M0+ cluster with replica set enabled (required for multi-document transactions), create a DB user, whitelist Render outbound IPs / `0.0.0.0/0` (with strong credentials), and copy the SRV connection string.
2. **Backend on Render (uses [render.yaml](file:///c:/Users/devan/Desktop/festscanner/render.yaml)):**
   - Root Directory: `server`
   - Build Command: `npm install` | Start Command: `npm start`
   - Health Check Path: `/api/health`
   - Environment Variables: `NODE_ENV=production`, `MONGODB_URI`, `CLIENT_ORIGIN=https://<your-vercel-domain>.vercel.app`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `QR_ED25519_PRIVATE_KEY`, `QR_ED25519_PUBLIC_KEY`, and SMTP credentials (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`).
3. **Frontend on Vercel (uses [vercel.json](file:///c:/Users/devan/Desktop/festscanner/client/vercel.json)):**
   - Root Directory: `client`
   - Build Command: `npm run build` | Output Directory: `dist`
   - Environment Variables (see [client/.env.example](file:///c:/Users/devan/Desktop/festscanner/client/.env.example)):
     - `VITE_API_URL=https://<your-render-api>.onrender.com`
     - `VITE_SOCKET_URL=https://<your-render-api>.onrender.com`
   - Verify HTTPS on Vercel (`Permissions-Policy: camera=(self)` allows camera access on Android Chrome and iOS Safari).

---

## 6. Offline Limitations & Browser Notes

- **Cross-Device Offline Duplicate Limitation:** When an event uses `Provisional Mode`, disconnected devices cannot detect admissions performed simultaneously on other disconnected devices until both devices synchronize. Switch events requiring guaranteed atomic one-time admission at disconnected gates to `Strict Mode` in Event Settings.
- **Browser Background Sync & PWA Install:** iOS Safari does not implement Web Background Sync (`SyncManager`) or `beforeinstallprompt`; users install via Safari *Share → Add to Home Screen*, and synchronization runs automatically in the foreground when connectivity returns or via **Retry Sync**.
- **HTTPS Requirement:** Camera access (`getUserMedia`) and Web Crypto (`crypto.subtle` AES-GCM storage encryption) require `HTTPS` in production (or `localhost` in local dev).

---

## 7. Test Procedures

```bash
# Server unit tests (Ed25519 crypto, JWT lifecycle, sanitizer, RBAC, validation)
npm --prefix server test

# Full integration, concurrency (2/10/30/50x), offline sync, organizer analytics & QA/perf suite
npm --prefix server run test:integration

# Frontend production build check
npm --prefix client run build
```

---

## 8. Real-World Dry Run Trial Checklist (50–100 Participant Event)

Use this practical checklist before going live at a venue:

1. **Pre-Event Setup (T-24h):**
   - [ ] Create event, configure custom registration fields, open at least 2 gates (`Main Gate`, `Secondary/VIP Gate`), and publish event.
   - [ ] Assign 2–4 volunteers across separate phones (Android Chrome + iOS Safari) and confirm each account logs into `/volunteer/scanner`.
   - [ ] Share `/register/<slug>` with 50–100 participants; confirm email/PDF tickets arrive and open cleanly on mobile screens.
2. **Offline Preparation (T-30m):**
   - [ ] Verify HTTPS domain loads cleanly; prompt volunteers to tap **Prepare for Offline Mode** on `/volunteer/scanner` and confirm `Offline Ready (AES-GCM)` badge.
   - [ ] Test Start/Stop camera + front/rear switching + torch in low-light conditions.
3. **Live Check-In & Interruptions Trial:**
   - [ ] Measure 20 consecutive scans online and log median response time (target `< 1000ms`).
   - [ ] Test intentional duplicate scan across two phones -> confirm 1 `ENTRY APPROVED` and 1 `ENTRY DENIED` (`Prior Check-In`).
   - [ ] Put 1 volunteer device into Airplane Mode, scan 5 tickets (`PROVISIONAL OFFLINE ENTRY`) + 1 forged QR (`ENTRY DENIED`), then restore connectivity and verify automatic/retry sync.
   - [ ] Record 1 duplicate scan across two airplane-mode phones, sync both, and verify organizer conflict card appears on `/admin/attendance` and resolves cleanly.
   - [ ] Record explicit check-outs on 5 exiting attendees and confirm `Current Occupancy` decreases accurately while re-entry remains blocked.
4. **Post-Trial Sign-Off Metrics:**
   - Registration success rate, Total unique check-ins vs total scans, Duplicate rejection accuracy, Measured online p50/p95 scan latency, Offline sync batch completion rate, and Exported CSV row count reconciliation.
