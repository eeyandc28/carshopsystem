# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

CarShop ERP: an auto repair shop management system (customers, vehicles, job orders, inventory, services/packages, suppliers & deliveries, cashier/payments, reports, RBAC + audit logs, web push notifications). React SPA frontend, installable as a PWA.

## Repository layout — three backends, know which one you're editing

The repo contains **three parallel implementations of the same `/api/v1` REST API**. They share route shapes and response formats, so the frontend can talk to any of them:

1. **`frontend/api/index.js` + `frontend/server/`** — Express app (CommonJS) deployed as a **Vercel serverless function** alongside the SPA (`frontend/vercel.json` rewrites `/api/*` to it). Talks directly to **Supabase** via the service key (`frontend/server/lib/supabase.js`) and issues its own JWTs (`JWT_SECRET`). This is the most complete Node implementation (roles, permissions, audit logs, payments, deliveries, reports, notifications) and is what recent production fixes target.
2. **`backend/` (Laravel 13, PHP 8.3)** — Sanctum token auth, Eloquent models, controllers in `backend/app/Http/Controllers/API/V1/`, routes in `backend/routes/api.php`, migrations in `backend/database/migrations/`. Also actively maintained (job order items, inventory stock movement logic live here).
3. **`backend/api/index.js` + `backend/src/`** — an older, smaller Express/Supabase API (subset of routes). Largely superseded by #1.

When fixing API behavior, check whether the same logic exists in both `frontend/server/routes/` and the Laravel controllers, and ask/confirm which one(s) need the change rather than assuming.

Database schema changes are tracked two ways: Laravel migrations, and hand-written SQL files at the repo root (`schema_*.sql`) plus `backend/supabase-schema.sql` meant to be run against Supabase. Supabase may lag behind the migrations — e.g. `frontend/server/routes/services.js` packs `inclusions` into the `description` field as a `<!--INCLUSIONS:[...]-->` comment when the column is missing, and unpacks it on read. Preserve that fallback.

## Commands

Frontend (`cd frontend`):
- `npm run dev` — Vite dev server (port 5173). Proxies `/api` to `VITE_BACKEND_URL` / `BACKEND_URL`, defaulting to `http://127.0.0.1:2223`.
- `npm run build` — production build to `dist/`
- `npm run lint` — ESLint

Laravel backend (`cd backend`):
- `composer dev` — serve + queue + pail logs + vite concurrently
- `php artisan serve` / `php artisan migrate`
- `composer test` (or `php artisan test`); single test: `php artisan test --filter=TestName`. Only the default example tests exist.
- `vendor/bin/pint` — PHP formatter

Legacy Node backend (`cd backend`): `npm run dev` (port from `PORT`, default 8001).

## Frontend architecture

- `src/services/api.js` — single axios instance; base URL is `VITE_API_URL` or `/api/v1`. Attaches `auth_token` from localStorage as a Bearer token; any 401 clears the token and hard-redirects to `/login`.
- `src/store/authStore.js` — Zustand auth store; login expects `{ access_token, user }`. `GET /api/v1/user` returns the user with `role`, `roles`, and `permissions`.
- RBAC: permissions are dotted strings (`job_orders.view`, `payments.create`, …; `*` = all). `src/hooks/usePermission.js` merges server-provided permissions with per-role fallback defaults; the server-side equivalent is `DEFAULT_ROLE_PERMS` in `frontend/server/middleware/permission.js`. Keep both lists in sync when adding permissions. Roles: `super_admin`, `admin`, `cashier`, `service_advisor`, `mechanic`, `inventory_staff`, `receptionist`.
- Routing in `src/App.jsx` (react-router v7) under `ProtectedRoute` + `Layout`; navigation in `src/components/layout/Sidebar.jsx`. Pages are flat in `src/pages/`.
- Printable documents (Service Invoice, payment receipt) are generated client-side with jsPDF/jspdf-autotable — see `src/pages/JobOrderDetails.jsx` and `src/utils/paymentReceiptTemplate.js`.
- Styling: Tailwind CSS v4 via `@tailwindcss/vite`.

## PWA / service worker

`frontend/public/sw.js` caches static assets and pages under a versioned name (`SW_VERSION`). **Bump `SW_VERSION` (and the header comment) whenever a deployed frontend change must reach users**, otherwise clients keep the stale cache. Web push uses VAPID keys (`VITE_VAPID_PUBLIC_KEY` on the frontend; `VAPID_*` on the server).

## Deployment (from DEPLOYMENT.md)

- Frontend: Vercel, root `frontend`, build `npm run build`, output `dist`, env `VITE_API_URL`.
- Laravel backend: Railway/Fly/Heroku via `backend/Dockerfile` or `Procfile`; run `php artisan migrate --force` on deploy; restrict `config/cors.php` origins in production.
