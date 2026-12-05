# EasyRide

EasyRide is a mobile-first Progressive Web App for local ride and parcel dispatch across neighboring South African communities. Riders can book without creating an account, drivers work as independent operators, and all payments are settled directly in cash.

## What is included

- Ride and parcel booking with exact browser geolocation, explicit Nominatim place search, optional draggable Leaflet/OpenStreetMap pins, and a fixed Haversine-based cash price shown only after both locations are selected.
- Secure rider trip references and opaque trip access tokens for tracking and chat.
- Driver registration, compressed number-plate photos, salted PBKDF2 PIN hashes, bearer sessions, failed-login lockout, and admin-assisted PIN resets.
- Driver availability, incoming requests, an atomic single-active-job claim, route preview, ETA controls, milestones, Maps navigation, phone fallback, and quick-reply job chat.
- Rider cancellation with atomic driver release before arrival, locked locations/prices after acceptance, phone-only active-trip recovery, and duplicate-booking prevention.
- Lightweight complaints linked to trip/driver records, plus admin resolution and resolved-entry deletion.
- Admin dashboard for driver approval, availability management, PIN reset verification, complaints, job protection, and D1 counts.
- Rolling D1 cleanup that keeps the last five non-flagged completed jobs per driver while preserving flagged incidents and their messages.
- Installable PWA icons and offline app-shell caching. API, job, and chat requests always use the network so operational data is never stale.

## Stack

- React 19, TypeScript, Vite
- Leaflet with OpenStreetMap tiles
- Cloudflare Workers and D1
- `vite-plugin-pwa` / Workbox
- Vercel frontend hosting

## Local development

Requirements: Node.js 20+ and a Cloudflare account for remote operations.

1. Install dependencies:

   ```bash
   npm install
   ```

2. Copy the environment examples:

   ```bash
   cp .env.example .env.local
   cp worker/.dev.vars.example worker/.dev.vars
   ```

3. Apply local D1 migrations:

   ```bash
   npm run db:migrate:local
   ```

4. Run the Worker and frontend in two terminals:

   ```bash
   npm run dev:worker
   npm run dev
   ```

The frontend runs at `http://localhost:5173` and the API at `http://127.0.0.1:8787`.

## Configuration

Frontend:

```env
VITE_API_URL=http://127.0.0.1:8787
```

For Vercel production, set:

```env
VITE_API_URL=https://easyride-api.jabukekana59.workers.dev
```

Worker local secrets belong in `worker/.dev.vars`. Production secrets must be set with Wrangler and must never be committed:

```bash
npx wrangler secret put ADMIN_KEY --config worker/wrangler.jsonc
```

## Database migrations

- `0001_init.sql` creates drivers, jobs, and job messages.
- `0002_auth_and_cleanup.sql` adds session auth, PIN salts and lockout, rider trip tokens/references, and PIN reset requests.
- `0003_complaints_and_polish.sql` adds route distance/place names and the complaints workflow.

Apply migrations before deploying a Worker version that depends on them:

```bash
npm run db:migrate:remote
npm run deploy:worker
```

## Verification

```bash
npm run lint
npm run build
npx tsc --noEmit -p worker/tsconfig.json
```

The health endpoint checks Worker and D1 connectivity:

```bash
curl https://easyride-api.jabukekana59.workers.dev/health
```

## API overview

Public:

- `GET /health`, `GET /availability`
- `GET /geocode/search`, `GET /geocode/reverse`
- `POST /jobs`, `POST /jobs/lookup`, `POST /jobs/active`
- `GET /jobs/:id`, `POST /jobs/:id/cancel`, `GET|POST /jobs/:id/messages`
- `POST /complaints`

Driver:

- `POST /auth/driver/register|login|logout|forgot-pin|reset-pin`
- `GET /driver/dashboard`, `PATCH /driver/availability`
- `POST /driver/jobs/:id/accept`
- `PATCH /driver/jobs/:id/eta|status`

Admin (requires `x-admin-key`):

- `GET /admin/dashboard`
- `PATCH /admin/drivers/:id`
- `PATCH /admin/pin-resets/:id`
- `PATCH /admin/jobs/:id/flag`
- `PATCH|DELETE /admin/complaints/:id`

## Operating notes

- Drivers are independent operators, not EasyRide employees.
- Payments are cash-only and are made directly between the customer and driver.
- The app never streams driver GPS coordinates to a rider.
- Admin reset codes are shown once after approval. Verify the driver by phone before sharing a code.
- Protect disputed or incident jobs with the admin flag so rolling cleanup never removes their records or messages.
- Public Nominatim calls are user-triggered (not autocomplete), proxied through the Worker, throttled, cached, and restricted to South African results.

## Repeatable integration check

With the local Worker running, this script verifies registration, approval, booking, numeric codes, fixed pricing, duplicate prevention, acceptance, active-trip lookup, cancellation release, arrival lock, complaints, and place search:

```bash
node scripts/integration-test.mjs
```
