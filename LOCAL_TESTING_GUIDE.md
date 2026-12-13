# FEST CHECK-IN — Local Testing & Verification Guide

This guide walks you step-by-step through installing, configuring, starting, and thoroughly testing **FEST CHECK-IN** on your local computer—including mobile smartphone camera scanning over HTTPS.

---

## 1. Required Software

- **Node.js** `v20.11+` (tested on `v24.16.0`) and **npm** `v10+`
- **MongoDB** — either:
  - Local **MongoDB Community Server** (`127.0.0.1:27017`), **or**
  - Cloud **MongoDB Atlas** free M0 cluster (recommended for replica-set transactions)
- **Modern Web Browser** — Chrome / Edge / Brave / Firefox on desktop, and Chrome (Android) or Safari (iOS) on mobile
- *(For testing real smartphone cameras on your local machine)* **One HTTPS tunnel** such as `ngrok` (`npx ngrok http 5173`) or **Cloudflare Tunnel** (`cloudflared tunnel --url http://localhost:5173`), or **USB ADB port forwarding** for Android (`adb reverse`).

---

## 2. Install Dependencies

Open a terminal in the project root folder (`festscanner/`) and install both backend and frontend packages:

```bash
npm --prefix server install
npm --prefix client install
```

---

## 3. Configure Environment Variables

### Backend (`server/.env`)

1. Copy `server/.env.example` to `server/.env` (or create `server/.env`):
   ```bash
   # PowerShell
   Copy-Item server/.env.example server/.env
   ```
   *(Bash/macOS/Linux: `cp server/.env.example server/.env`)*
2. Generate persistent **Ed25519 QR signing keys** and **JWT secrets** directly into `server/.env`:
   ```bash
   npm --prefix server run generate:keys -- --write
   ```
3. Inspect `server/.env` and verify these values are set:
   ```env
   NODE_ENV=development
   PORT=5000
   CLIENT_ORIGIN=http://localhost:5173
   MONGODB_URI=mongodb://127.0.0.1:27017/fest_checkin
   JWT_ACCESS_SECRET=<generated>
   JWT_REFRESH_SECRET=<generated>
   QR_ED25519_PRIVATE_KEY=<generated>
   QR_ED25519_PUBLIC_KEY=<generated>
   ```
   - *(Optional)* Configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, and `SMTP_FROM` if you want real confirmation emails sent on registration. If left blank, registration still succeeds cleanly and returns ticket details immediately.

### Frontend (`client/.env`)

For local development with Vite's proxy (`/api` -> `http://localhost:5000` and `/socket.io` -> `http://localhost:5000`), **you do not need a `client/.env` file**. Only create `client/.env` (from `client/.env.example`) when building/connecting to a separate remote backend URL (`VITE_API_URL`, `VITE_SOCKET_URL`).

---

## 4. Connect MongoDB Atlas (Recommended Alternative to Local MongoDB)

If you use **MongoDB Atlas** instead of local `mongod`:

1. Log in to [MongoDB Atlas](https://cloud.mongodb.com/) and create a free **M0** cluster.
2. Under **Database Access**, create a database user with **Read and write to any database** permissions and save the username/password.
3. Under **Network Access**, click **Add IP Address** and select **Add Current IP Address** (or `0.0.0.0/0` temporarily for local testing).
4. Under **Database → Connect → Drivers**, copy your SRV connection string:
   ```env
   MONGODB_URI=mongodb+srv://<username>:<password>@<cluster-host>/fest_checkin?retryWrites=true&w=majority
   ```
5. Paste that string into `server/.env` as `MONGODB_URI`.

---

## 5. Start the Backend Server

From the root folder (`festscanner/`):

```bash
npm --prefix server run dev
```

Confirm the terminal logs:
```text
[db] Connected to MongoDB
[server] FEST CHECK-IN API + Socket.IO listening on http://localhost:5000
```

You can also verify the health endpoint in your browser or terminal:
`http://localhost:5000/api/health` -> should return `{"success":true,"service":"fest-checkin-api",...}`.

---

## 6. Start the Frontend Server

Open a **second terminal** in `festscanner/` and run:

```bash
npm --prefix client run dev
```

Vite will print:
```text
Local: http://localhost:5173/
```

---

## 7. Open the Application

Open your desktop browser and go to:

**`http://localhost:5173`**

---

## 8. Create an Organizer Account

1. Click **Organizer Login** (or visit `http://localhost:5173/admin/login`).
2. Click **"Register New Organization"** (or toggle to Organizer Sign-Up).
3. Enter your **Name**, **Organization Name** (e.g., `"Campus Events Team"`), **Email**, and **Password** (minimum 8 characters, mixed complexity).
4. Submit to log straight into `/admin`.

*(Alternatively, run `npm --prefix server run seed:admin` to bootstrap an organizer using `SEED_ADMIN_*` in `server/.env`.)*

---

## 9. Create & Publish an Event

1. On `/admin`, click **Create Event**.
2. Fill in:
   - **Event Name** (e.g., `"Winter Live Concert"` or `"Robotics Fest"`), **Category** (College Fest, Concert, Workshop, Conference, Private Party, etc.), **Venue**, **Start/End/Registration Close times**, **Capacity**, and **Gates** (e.g., `"Main Gate, VIP Entry"`).
   - *(Optional)* Add custom registration fields or click **Preset: College Fest** / **Preset: Concert**.
   - Select **Offline Admission Policy** (`Provisional Mode` or `Strict Mode`).
3. Click **Publish Event & Generate Registration URL**.
4. Copy the generated shareable link (`/register/<event-slug>`) shown above the KPI cards.

---

## 10. Register an Attendee

1. Log out (or open an **Incognito/Private window** so you stay signed in as Organizer in window 1!).
2. Visit `/register` or paste your copied `/register/<event-slug>` URL.
3. Fill in the attendee details configured for that event and create an attendee password.
4. Submit the form to complete registration cleanly.

---

## 11. View & Download the QR Ticket

1. Immediately after registering (or by signing in via `/login`), go to **My Tickets** (`/student`) or **Ticket Details** (`/ticket`).
2. Confirm the dark digital ticket card displays the **Event Name**, **Attendee Name**, **Registration ID**, **Ticket ID (`TKT-...`)**, **VALID TICKET** status badge, and sharp Ed25519-signed **QR code**.
3. Click **Download PDF Ticket** to generate and verify the downloadable mobile/printable PDF pass.

---

## 12. Assign & Log In as a Volunteer

1. In your Organizer window (`/admin/volunteers`), select your event via the **Event Switcher**.
2. Enter a volunteer's **Full Name**, **Email**, and select an **Assigned Gate** (or `All Gates`), then click **Assign Volunteer**. Note the temporary password shown in the confirmation toast.
3. On a phone or separate browser session, visit `/volunteer/login` and sign in with that volunteer's email and password. You will land on **`/volunteer/scanner`**.

---

## 13. Scan Using a Mobile Smartphone Camera (HTTPS Required!)

**Important Networking & Browser Rule:**
A smartphone **cannot** open `http://localhost:5173` (because `localhost` on a phone refers to the phone itself, not your computer!). Furthermore, mobile browsers **block camera access (`getUserMedia`) and Web Crypto `AES-GCM`** on plain LAN HTTP addresses like `http://192.168.1.10:5173`. Mobile browsers **require `https://`**.

Choose **one** of these two safe local setups for real phone testing:

### Option A — Quick HTTPS Tunnel (Works on BOTH Android & iPhone)
1. Ensure backend (`:5000`) and Vite (`:5173`) are running on your computer.
2. Start a temporary HTTPS tunnel pointing to Vite port `5173`:
   - Using Cloudflare Quick Tunnel (free, no signup):
     ```bash
     npx cloudflared tunnel --url http://localhost:5173
     ```
   - *(Or using ngrok: `npx ngrok http 5173`)*
3. Copy the generated `https://....trycloudflare.com` (or `https://....ngrok-free.app`) URL.
4. Add that exact HTTPS origin to `CLIENT_ORIGIN` in `server/.env` (comma-separated) and restart the backend so CORS & Socket.IO accept it:
   ```env
   CLIENT_ORIGIN=http://localhost:5173,https://your-tunnel-url.trycloudflare.com
   ```
5. Open that `https://` URL on your **iPhone Safari** or **Android Chrome**, sign in as Volunteer, tap **Start Scanner**, allow camera permissions, and point the rear camera at the QR ticket displayed on your desktop screen!
   - *(Note: If Vite blocks unknown tunnel hostnames, temporarily add `server: { allowedHosts: true }` or run through ngrok/localhost forwarding.)*

### Option B — Android USB Port Forwarding (No Tunnel Needed)
1. Enable **USB Debugging** on Android and connect via USB cable.
2. Open desktop Chrome -> `chrome://inspect/#devices` -> click **Port forwarding...** -> forward `5173` -> `localhost:5173`.
3. Open `http://localhost:5173` directly in **Android Chrome** on your phone (Chrome treats `http://localhost` on USB forwarding as a secure context, enabling both Camera and AES-GCM IndexedDB!).

---

## 14. Test Duplicate Entry Prevention

1. With the Volunteer scanner **`Online`**, scan the attendee's valid QR ticket (or verify its `TKT-...` code manually).
   - Confirm **`ENTRY APPROVED`** (green screen, chime, attendee & gate info).
2. Scan the **exact same QR ticket or `TKT-...` code a second time** (either on the same phone or another online phone).
   - Confirm **`ENTRY DENIED`** (red screen) with the previous check-in gate and timestamp (`Prior Check-In: ...`).

---

## 15. Test Offline Scanning & Policies

1. While still **`Online`** on `/volunteer/scanner`, tap **Prepare for Offline Mode**.
   - Confirm **`Offline Ready`**, **`AES-GCM`**, cached pass count, and **`Policy: Provisional Mode`**.
2. Switch the volunteer's device to **Airplane Mode** (or click the **`Online`** pill in the scanner bar to simulate **`Offline`** mode).
3. Scan a **unused valid ticket** (`PROVISIONAL OFFLINE ENTRY` banner appears; **`Pending Scans`** increments to `1`).
4. Scan that **same ticket a second time** on the same offline device -> confirm local duplicate block (**`ENTRY DENIED (OFFLINE)`**).
5. Scan a forged/invalid string like `tamperedPayload.tamperedSig` -> confirm offline Ed25519 signature rejection (**`ENTRY DENIED (OFFLINE)`**).
6. *(Optional)* Switch the event's **Offline Admission Policy** to **`Strict Mode`** in `/admin/settings`, re-prepare the device, go offline, and verify that scans are denied immediately until connectivity returns.

---

## 16. Test Offline Synchronization & Conflict Detection

1. Turn off **Airplane Mode** (or click **`Offline`** back to **`Online`**).
2. The scanner automatically uploads pending records in batches (or click **`Retry Sync`**).
   - Confirm **`Pending Scans`** returns to **`0`**, **`Synchronized`** updates cleanly, and **`Last Sync`** timestamp appears.
3. To test **cross-device duplicate conflicts**:
   - Prepare **two** phones while online -> switch **both** phones into Airplane Mode -> scan the **same unused ticket** on Phone A and Phone B -> reconnect Phone A first (`approved`), then reconnect Phone B (`conflict_duplicate`).
   - On desktop `/admin/attendance`, inspect **Device Synchronization Telemetry** and the side-by-side **Offline Synchronization Conflicts** card (`1st Admission` vs `Offline Conflict`), enter a note, and click **Mark Reviewed**.

---

## Running Automated Test Suites Locally

```bash
# Server unit tests
npm --prefix server test

# Full integration, concurrency (2/10/30/50x), offline sync, organizer analytics & QA/perf suite
npm --prefix server run test:integration

# Frontend production build check
npm --prefix client run build
```
