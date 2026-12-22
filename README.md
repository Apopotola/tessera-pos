# Tessera POS

Point of sale for Kenyan wines & spirits retail: bottle-size variants, an append-only stock ledger, M-PESA reconciliation and KRA eTIMS integration.

- Requirements (approved): [docs/Tessera-POS-Requirements-Analysis.pdf](docs/Tessera-POS-Requirements-Analysis.pdf)
- Conventions for contributors and AI assistants: [CLAUDE.md](CLAUDE.md)
- Architecture notes: [docs/architecture.md](docs/architecture.md)

## Stack

| Layer | Technology |
| --- | --- |
| API | Laravel 12, PHP 8.4, `nwidart/laravel-modules` 12, Sanctum (SPA cookies), spatie/laravel-permission, L5-Swagger |
| Web | Next.js 16 (App Router), React 19, TypeScript, Mantine 8, Redux Toolkit, Axios, Tabler Icons |
| Data | PostgreSQL 16 (database cache, queue and sessions; no Redis) |

## Repository layout

```
backend/            Laravel API
  app/              Cross-cutting code (ApiResponse, OpenAPI root, providers)
  Modules/          One folder per business module (API-only)
  stubs/            Customised module generator stubs
frontend/           Next.js app
  api/              Axios client, URL constants, endpoint modules
  app/              Routes: (auth)/login, (content)/[...slug] workspace
  components/       Layout, auth guard, workspace (tabs + ViewRegistry), shared UI
  modules/          Feature screens grouped by backend module
  store/            Redux Toolkit store and slices
  types/            API contracts mirroring Laravel Resources
docs/               Requirements and architecture
compose.dev.yaml    Local PostgreSQL + Redis (optional)
Dockerfile          One image: Nginx + PHP-FPM + Next.js (see "Docker")
docker/             Image config (Nginx, PHP, Supervisor, entrypoint)
docker-compose.yml  PostgreSQL + the app on :8080, optional public tunnel
render.yaml         Render Blueprint for the free demo
```

## Local development

Default ports are **3010** (web) and **8010** (API), so Tessera runs alongside NAMRIMS on 3000/8000.

### 1. Database

Use a local PostgreSQL 16, or start one with Docker:

```bash
docker compose -f compose.dev.yaml up -d
```

Create the databases `tessera_pos` and `tessera_pos_test` if your server does not have them.

### 2. Backend

```bash
cd backend
cp .env.example .env        # then set DB_PASSWORD
composer install
php artisan key:generate
php artisan migrate --seed
php artisan serve   # 127.0.0.1:8010 (SERVER_HOST/SERVER_PORT in .env)
```

**Windows:** use PHP 8.4 (with Laravel Herd: `php84 artisan …`; XAMPP's `php` is 8.2) and start the API with `php84 artisan serve --no-reload`. Without `--no-reload` Laravel starts the server with a reduced environment, which on some Windows machines fails with *Failed to listen on 127.0.0.1:8010 (reason: ?)*.

Seeding creates the MAIN branch, the six default roles, the navigation menu and a local Owner account (`owner@tessera.test` / `password`, local and testing only). Outside local, set `TESSERA_OWNER_EMAIL` and `TESSERA_OWNER_PASSWORD` before seeding.

API docs: `php artisan l5-swagger:generate`, then open http://localhost:8010/api/documentation.

### 3. Frontend

```bash
cd frontend
cp .env.example .env.local  # optional; defaults work locally
pnpm install
pnpm dev
```

Open **http://localhost:3010** (use `localhost`, not `127.0.0.1`, so the Sanctum cookie is shared with the API).

### Local demo accounts (created by `migrate --seed` when `APP_ENV=local`)

| Person | Sign in | Till PIN |
| --- | --- | --- |
| Business Owner | `owner@tessera.test` / `password` | 1470 |
| Wanjiru Mwangi (Branch Manager) | `manager@tessera.test` / `password` | 4826 |
| Otieno Kamau (Cashier) | till only | 2580 |
| Amina Hassan (Cashier) | till only | 3691 |
| Njeri Wambui (Storekeeper) | `njeri@tessera.test` / `password` | — |
| Faith Achieng (Accountant) | `accountant@tessera.test` / `password` | — |
| Tessera Support (all settings, incl. KRA PIN and eTIMS) | `support@tessera.test` / `password` | — |

### Demo walkthrough

Before a client demo, run `php artisan db:seed --class=DemoShowcaseSeeder --force` (local only, safe to repeat). It switches two-step login off for the owner, resets the PINs above, opens a KES 30,000 credit account for *Demo Lounge & Grill*, and adds two approved promotions and a liquor licence expiring in 20 days. The role-by-role demo script and the latest walkthrough results are in [docs/Tessera-POS-Demo-Walkthrough.pdf](docs/Tessera-POS-Demo-Walkthrough.pdf).

### Full demo shop

For a client demo with a shop that looks lived-in, start from a fresh database (local only):

```bash
php artisan migrate:fresh --seed
php artisan db:seed --class=DemoShowcaseSeeder --force
php artisan db:seed --class=DemoShopSeeder --force
```

`DemoShopSeeder` (about 2 minutes) builds **Spanish Wines & Spirits** with two branches (Kobil Imara Daima and Westlands) through the real services, so every figure agrees:

- **Catalogue:** about 70 products / 90 items in every category: blended and single-malt Scotch, Irish and American whiskey, vodka, gin, brandy and cognac, rum, tequila, liqueurs, red, white, rosé and sparkling wine, port, beer (with 24-bottle crate barcodes), cider and ready-to-drink, plus the usual mixers, soft drinks, water, energy drinks and ice (0% ABV, so they also show the licensed-hours lock). Popular spirits sell by the 25 ml tot; beer, wine and soft drinks have trade prices for wholesale customers.
- **Suppliers:** six (spirits, wines, breweries, soft drinks, premium imports), with contacts and payment terms.
- **Customers:** six, three of them trade accounts on credit.
- **Trading:** opening stock at both branches, 13 days of sales (cash, M-PESA, card, on account), daily cash-ups signed off (one KES 200 short), today's shift open at Kobil Imara Daima, items running low.
- **Open paperwork:** a purchase order waiting for approval, one sent and awaiting delivery, a supplier invoice on query (overcharged), whisky in transit to Westlands, a breakage, a return to the supplier and an expense waiting for a manager, and a stock count in progress.

The owner shows as *David Kiprop* (still `owner@tessera.test` / `password`). Names of suppliers and customers are fictional; phone numbers and KRA PINs are dummies. The Docker and Render demos load this shop automatically on their first start (`TESSERA_DEMO=true`).

Owner, Admin and Tessera Support accounts use **two-step login**: the first sign-in shows a QR code for an authenticator app (Google Authenticator, Microsoft Authenticator, Authy) and then recovery codes. For demos without a phone, Tessera Support can switch it off for everyone under **Settings → Staff and roles**; owners cannot change it.

### Setting up a till

1. On the till device, open **http://localhost:3010/till** and choose **Manager sign in**.
2. Sign in as the owner or a manager with branch-management rights, then name the till (e.g. *Till 1 · Main counter*) and its opening float.
3. The manager is signed out and the device shows **Enter your PIN**. Cashiers type their PIN (there is no list of names) and start their shift. Each PIN belongs to one person.

Lost or replaced device: **Administration → Branches → Tills → Disconnect**. Staff and PINs: **Administration → Users & roles**.

## Docker

One image runs everything behind one origin: **Nginx** in front, **PHP 8.4-FPM** for `/api`, `/sanctum`, `/storage` and the Swagger docs (`/api/documentation`), and the **Next.js** standalone server for the rest. **Supervisor** also runs the scheduler (`php artisan schedule:work`: eTIMS every minute, notifications, the nightly low-stock digest, customer anonymisation and the 23:30 ledger check) and the queue worker (`php artisan queue:work database`, eTIMS submissions). There is no Redis: cache, queue and sessions use the database.

```bash
docker compose up -d --build
```

Open **http://localhost:8080** and sign in as `owner@tessera.test` / `password` (demo mode: two-step login is off, the till PINs are in *Local demo accounts*). The first start takes about a minute.

- **On every start** (`docker/entrypoint.sh`) the container waits for PostgreSQL, runs `migrate --force`, seeds **only an empty database** (with `TESSERA_DEMO=true` it also loads the full demo shop: `DemoShowcaseSeeder` and `DemoShopSeeder`, about 2 minutes on the first start), links storage, generates the API docs and caches config, routes, views and events.
- **APP_KEY:** taken from the environment; locally one is generated on the first start and kept in the `app-storage` volume, so sessions and encrypted settings survive rebuilds.
- **Demo settings:** `APP_ENV=local`, `APP_DEBUG=false`, `MPESA_DRIVER=fake`, `ETIMS_DRIVER=disabled`. Override any of them in a root `.env` (not committed), e.g. `APP_PORT=9090`.
- **Share it:** `docker compose --profile share up -d` adds a free Cloudflare quick tunnel; the public HTTPS link is in `docker compose logs tunnel` (look for `trycloudflare.com`). It changes every time the tunnel restarts.
- **Reset everything:** `docker compose down -v` (deletes the database and uploads).
- `compose.dev.yaml` is unchanged: it only starts PostgreSQL for `php artisan serve` + `pnpm dev`.
- The browser calls the API on the same origin because the image is built with `NEXT_PUBLIC_API_SAME_ORIGIN=true`; local development on ports 3010/8010 is unaffected.

## Production deploys (VPS, GitHub Actions)

`pos.tesseratech.co.ke` (Epic Lounge) runs `docker-compose.yml` in `/opt/tessera/pos-demo` on the VPS as compose project **`tessera-pos-demo`** (the file's own `name:` is for local use, so always pass `-p tessera-pos-demo` there). Each further client is its own copy on the same VPS, with its own folder, project, database, port and local image (set in that folder's untracked `docker-compose.override.yml`): **Spanish Wines & Spirits** is `/opt/tessera/spanish-wines`, project `tessera-spanish-wines`, `spanishwines.tesseratech.co.ke` ([docs/spanish-wines-server-setup.md](docs/spanish-wines-server-setup.md)). `.github/workflows/deploy.yml` deploys every push to `main` once **CI** has passed, to one shop after the other (its `matrix`; a shop whose folder is not on the server is skipped, and a failure stops the shops after it):

1. GitHub builds the image and pushes it to `ghcr.io/apopotola/tessera-pos:<commit>` (nothing is built on the VPS).
2. Over SSH, the VPS pulls it, backs up the shop's database to `~/pos-backups/` (`pos-*` for Epic Lounge, `spanish-wines-*` for Spanish Wines; the last 14 of each are kept; an empty backup stops the deploy), tags it as the shop's local image (`tessera-pos:latest` for Epic Lounge) and recreates only the `app` container. Migrations run as it starts.
3. It waits up to about 7 minutes for the health check. If the app is not healthy, the previous image is put back and the run fails. Migrations that already ran are not undone; restore the backup if one must be.

**One-time setup:** make a deploy key (`ssh-keygen -t ed25519 -f tessera-deploy -N ""`), append `tessera-deploy.pub` to `~/.ssh/authorized_keys` of a user that can run Docker on the VPS, and make sure SSH (port 22 or `VPS_PORT`) accepts connections from GitHub's runners. Then add the repository secrets `VPS_HOST` (the server's IP), `VPS_USER`, `VPS_SSH_KEY` (the contents of `tessera-deploy`) and optionally `VPS_PORT`. **Actions → Deploy → Run workflow** deploys the current `main` by hand. The `production` environment can be given required reviewers to approve each deploy.

## Free demo hosting (Render + Neon)

`render.yaml` is a Render **Blueprint**: one free Docker web service built from the `Dockerfile`, with the health check on `/api/v1/ping`. The database is a free **Neon** PostgreSQL project (Render's own free PostgreSQL is deleted after 30 days); `DB_SSLMODE=require`.

1. **Neon** (neon.tech): create a project in *AWS Europe Central 1 (Frankfurt)*, PostgreSQL 16. From *Connect*, switch *Connection pooling* off and note the host, user and password (database `neondb`).
2. **APP_KEY:** run `php -r "echo 'base64:'.base64_encode(random_bytes(32)), PHP_EOL;"` once and keep the value.
3. **Render** (render.com): *New → Blueprint*, pick this repository and branch `main`. Fill in `APP_KEY`, `DB_HOST`, `DB_USERNAME` and `DB_PASSWORD` when asked, then *Apply*. The first build takes about 10 minutes.
4. Open the service URL (`https://tessera-pos-demo.onrender.com` or similar) and sign in as `owner@tessera.test` / `password`. `APP_URL` defaults to Render's public URL.

**Free-plan limits:** the service **sleeps after 15 minutes without visits** and takes **about a minute to wake**; anything uploaded (logos, branding images) is **lost when it sleeps or redeploys** (no disk on the free plan; the database keeps everything else). 512 MB of RAM, so PHP-FPM runs at most 4 workers and large PDF exports stop at 2,000 rows. Neon's free database suspends when idle and wakes on the first query. This is for demos only: a real shop needs a paid plan, `APP_ENV=production`, its own owner account (`TESSERA_OWNER_EMAIL`, `TESSERA_OWNER_PASSWORD`), `MPESA_DRIVER=daraja` and eTIMS.

## Checks

```bash
cd backend && php artisan test && vendor/bin/pint --test && composer validate
cd frontend && pnpm lint && pnpm typecheck && pnpm test && pnpm build
```

`pnpm test` runs the frontend unit tests (`modules/**/*.test.ts`, e.g. the receipt printer) on the Playwright runner in Node: no browser, server or database.

### Till end-to-end tests

`frontend/e2e/` drives the real till screens in Microsoft Edge (Playwright): the owner sets up a till, a cashier signs in with a PIN (a wrong PIN is refused), and then:

- a cash sale with change;
- the wine promotion paid by demo M-PESA;
- a sale on a customer's account;
- lock / unlock, keeping the sale;
- a cash-up that balances.

The suite uses its own database, API (port 8011) and production build (port 3011), so development data is untouched. Every run rebuilds the `tessera_pos_e2e` database from the seeders. Create it once with `createdb -U postgres tessera_pos_e2e`, then:

```bash
cd frontend && TESSERA_PHP=/path/to/php8.4 pnpm e2e
```

`TESSERA_PHP` defaults to `php` on the PATH. Set `E2E_BROWSER_CHANNEL=chrome` to use Chrome instead of Edge. The run takes about 2 minutes, including the build. Failures leave a screenshot and trace in `frontend/test-results/`.

## Module status

| Module | Backend | Frontend view(s) |
| --- | --- | --- |
| Auth | Sign-in by email or phone, "keep me signed in", till PIN sign-in, staff accounts and PINs, throttling, audit | Login page, Users & roles |
| Authorization | Permissions, 6 default roles, permission-filtered menus | Sidebar |
| Organisation | Business, branches, locations, branch access, till devices (pair / disconnect) | Branches & tills, till setup |
| Sales | Till selling priced from the approved price list (idempotent on the till's sale id), cash / M-PESA code / card / split tenders, manager-PIN approvals (price override, discount above limit, high-value void, refund), returns by receipt (sealed → shop floor, opened → quarantine), void log, shift cash-up with expected cash, sales immutable in the database; sell by tot (open-bottle tracking with append-only pours and manager write-off); park / recall sales | Till: PIN screen, selling screen with tot buttons, park/recall, 80 mm receipt printing, returns/reprint; back office: Sales list with receipt detail, Shifts & cash-ups, Open bottles (tots) |
| AuditTrail | Append-only log (DB trigger), logger service, list API | Audit log |
| Catalogue | Brands, categories, products, size variants, packs, barcodes, barcode lookup, dated retail/wholesale prices with owner approval (append-only, DB trigger), product photos (any size: the browser shrinks them to 1200 px before upload; the API takes JPEG/PNG/WebP up to 8 MB and at least 100 px, re-encoded to an 800 px WebP without metadata, served publicly at `/catalogue/product-images/…`, change and removal audited) | Products, product detail (photo, sizes), price changes, brands & categories |
| Dashboard | Owner KPIs from the requirements: net sales vs the same weekday last week, takings by tender, gross profit and margin, discounts/voids/refunds by cashier, shrinkage as % of cost of goods, cash variance by cashier (30 days), low stock with fast movers first, best sellers and slow movers (no sale in 60 days), stock value, eTIMS pending/failed with the oldest wait, branch comparison; plus stock, purchasing and cash-up alerts | Dashboard (each KPI opens its report; tiles per role in Settings) |
| Inventory | Append-only stock ledger (DB trigger), balances, weighted average cost per branch, adjustments (breakage, losses, found, opening) with maker–checker, transfers via in-transit with shortfall → transit breakage, blind counts, reorder levels; stock overview (`GET /inventory/overview`: value at cost and at selling price, potential profit on the VAT-exclusive price, low and out-of-stock counts; cost figures only with `reports.profit.view`) | Stock dashboard (value tiles, fast movers, slow & dead stock, reorder list), stock levels (status chips, category, buying/selling price, margin, value, photo), receive stock, breakages & adjustments, transfers, stock counts + count sheet, stock ledger |
| Purchasing | Suppliers (last cost per item), purchase orders with VAT and maker–checker approval, goods received into stock at PO cost (damaged-on-arrival kept out), supplier invoices with three-way match, returns to supplier with credit note | Receive stock (full-page GRN against an approved order: delivery details, items, GRN summary with payment terms and due date), purchase orders + PO detail, supplier invoices, returns to supplier, suppliers |
| Payments | M-PESA Express (STK Push) with Daraja callback + status query, customer-initiated Till/Paybill (C2B) payments pooled until matched, M-PESA tender confirmed only by a Safaricom confirmation, back-office matching of typed codes; drivers `daraja`, `fake` (demo), `manual` | Till: send payment request / pick customer's payment; M-PESA reconciliation screen |
| Compliance | eTIMS transactional outbox (every sale and return queued in its own transaction), credit notes referencing the signed invoice, retry back-off 1→30 min, refused data held as "needs fixing", daily POS vs KRA-signed reconciliation, dashboard alerts; drivers `fake` (mock KRA) and `disabled` — VSCU/OSCU driver pending the KRA v2.0 spec | eTIMS monitor (invoices & credit notes, daily check); receipts print KRA invoice no., signature and QR |
| Reports | 14 reports off the immutable ledgers (sales summary, by item/product/category/brand, by cashier/branch/tender, voids-discounts-overrides, returns; stock on hand, valuation as at a date, losses by reason, count variance, transfers, low stock; gross profit, cash-ups, purchases by supplier) with branch/date/category/brand/staff filters, cost columns hidden without `reports.profit.view`, CSV export gated by `reports.export` and audit-logged | Report centre (grouped catalogue incl. links to existing screens) + one report tab per report with totals, Print, CSV and A4 PDF |
| Settings | One registry of ~75 settings in 9 sections; scoped values (till → branch → business → default); admin levels (Tessera support / owner / branch manager); every change logged with history and undo; industry presets that keep the owner's own changes; encrypted secrets; branding uploads; locked-after-first-use rules | Settings screen; live branding (colours, logo, favicon, login page); settings drive the till, receipts, approvals, stock, payments, eTIMS and dashboard |
| Credit & supplier payments (Phase 2) | Customer credit accounts (limit, terms, on hold at 0), sales "on account" at the till with manager approval over the limit, returns refunded to the account, payments received and reversed, statements and aging; supplier balances from invoices − payments − credit notes, partial payments and reversals, invoices on query, aging; receivables/payables aging reports; append-only payment tables | Customers → Customer accounts, customer credit section; Purchasing → Supplier accounts; till "On account" payment |
| Notifications (Phase 2) | Alerts raised from sales (item crosses its reorder level), large refunds, cash-ups outside the allowed variance, KRA-refused invoices, eTIMS waiting too long, nightly low-stock digest and the end-of-day summary; in-app inbox per user by permission and branch; SMS / WhatsApp / email outbox for owners (SMS and WhatsApp demo-logged until a provider is chosen) | Header bell; Administration → Messages sent |
| Promotions (Phase 2) | Owner-approved price rules (maker–checker; an owner's own is approved at once): % or KES off, minimum quantity across matching items (mix and match), categories / brands / items, bottles or tots, dates, weekdays, happy-hour window, branches; best promotion per line applied by the API and mirrored at the till (offline too); recorded on the sale line and sent to eTIMS as discount | Catalogue → Promotions; till shows promotions per line; receipts |
| Expenses & licences (Phase 2) | Expenses / petty cash with maker–checker approval (never your own), reversal instead of edits (DB trigger), cash paid out of a till drawer witnessed by a manager's PIN and taken off the expected cash; expenses report; licence & permit register per branch with 60/30-day expiry alerts, renewals as new entries, optional licence number on receipts | Expenses; till menu "Pay out cash"; Compliance → Licences & permits |
| Customers | Registered wholesale / B2B customers (business name, KRA PIN, wholesale flag); wholesale price tier and buyer PIN on the eTIMS invoice when picked at the till; purchase history; contact details for managers only, record views logged; Owner/Admin data export and anonymisation (sales kept); retention job anonymises customers inactive 24 months | Customers list + customer tab (history, export, anonymise); till customer picker |

## M-PESA (Payments module)

`MPESA_DRIVER` in `backend/.env` picks how M-PESA works:

| Driver | Use | Behaviour |
| --- | --- | --- |
| `fake` | Demo / local development | Payment requests are "approved" after 5 seconds (`MPESA_FAKE_DELAY`); a phone ending in `000` declines. The till shows a **Demo: simulate customer paying** button. No money moves. |
| `daraja` | Sandbox or live Safaricom | Needs the `MPESA_*` credentials in `.env.example`, a public HTTPS `MPESA_CALLBACK_BASE_URL` (ngrok in development) and a long random `MPESA_CALLBACK_TOKEN`. Run `php artisan mpesa:register-c2b` once per till/paybill. |
| `manual` | No integration yet | Cashier types the M-PESA code; the payment stays *unverified* until matched on the reconciliation screen. |

Tests always run with `manual` (set in `phpunit.xml`); the Payments tests switch drivers themselves.

## eTIMS (Compliance module)

`ETIMS_DRIVER` in `backend/.env`:

| Driver | Behaviour |
| --- | --- |
| `fake` | Mock KRA for demos: signs invoices (CU invoice number, signature, QR), refuses items with no KRA item class code, and `ETIMS_FAKE_OFFLINE=true` simulates KRA being unreachable. Receipts say **DEMO eTIMS — NOT A KRA INVOICE**. |
| `disabled` | Invoices are queued but never sent; they stay *pending* (never shown as compliant). |

Each sale is sent right after it commits. Retries and anything missed run from the scheduler — in development keep this running next to the server:

```bash
php artisan schedule:work
```

`php artisan etims:process` sends everything due immediately. The real VSCU/OSCU driver implements `Modules\Compliance\Contracts\EtimsGateway` once the KRA v2.0 spec and sandbox access (etims-sbx.kra.go.ke) are available; KRA field names in `EtimsPayloadBuilder` are marked REQUIRES VALIDATION.

The PostgreSQL session timezone is set to `APP_TIMEZONE` (config/database.php) so timestamps written by Laravel and by Postgres agree.

## Offline till

When the connection drops the till keeps selling for **cash, card and M-PESA till codes** from a copy of the catalogue saved on the device (IndexedDB): prices, barcodes, shelf stock and registered customers, refreshed every 10 minutes while online.

- The till also works from its saved copy while online, so a slow connection does not hold the queue: search, scanning, favourites and promotions use the saved items (the server is asked only about an item or barcode the till does not have), and product photos are kept on the device. The copy is refreshed at every sign-in and every 10 minutes; the server still prices and checks every sale.
- A cash or card sale the server has not answered within 8 seconds is saved on the till like an offline sale and sent again by itself; it is recorded once. M-PESA, on-account and manager-approved sales wait for the server.
- Offline sales print a receipt with a provisional number (`OFFLINE-<till>-0001`) marked *recorded offline*; the official number and the eTIMS invoice follow when the sale reaches the server.
- Queued sales are sent in order as soon as the connection is back. The server keeps the time of sale, prices the sale as it was then, and records it once even if it is sent twice (`clientId`). Refused sales stay on the till as *needs attention* for a manager.
- **M-PESA offline (till codes):** the customer pays to the shop's till or paybill as usual and shows the message. The cashier checks the amount and types the 10-character code under *M-PESA*; the till warns that it cannot be checked yet. A code can be used only once on a till (checked on the till and by a unique index on the server, `offline_mpesa_codes`).
  - When the sale reaches the server, the code is matched against the payments that reached the shop (C2B confirmations): same amount, not used on another sale, not taken at another branch, and paid to *Settings → Payments → Till or Paybill number / Daraja shortcode* when those are set. A match confirms the payment exactly as at an online till.
  - Safaricom's confirmation can arrive late: the till keeps the sale (*Waiting for M-PESA*) and sends it again every 2 minutes. After `SALES_OFFLINE_MPESA_WAIT_HOURS` (default 24) from the time of sale, or at once if the code is used, for another amount or for another till, the sale is recorded with the payment **unverified** and managers with `payments.reconcile` at that branch get an alert (*Offline M-PESA not confirmed*, always on). They match or chase it on *Payments → M-PESA reconciliation*. Every such sale is in the audit log (`sales.offline_mpesa.flagged`).
  - **Send without waiting** (in the *Waiting for M-PESA* box) records the sale now with the payment unverified, for example to end the shift; the manager is told the same way.
- Offline, these wait for the connection: M-PESA payment requests and picking a customer's payment, sales on account, manager approvals (overrides, big discounts, large voids, refunds), returns, parking, locking and ending the shift. A shift cannot end while its offline sales are still sending.
- A cashier already signed in when the connection dropped can keep selling, even after reloading the page (production builds cache the till page with `public/sw.js`).
- **PIN sign-in offline** (`modules/till/offline/offlineSignIn.ts`): a cashier who signed in on that till online in the last 7 days can sign in with the same PIN, and start the day's shift, without a connection.
  - The till keeps a keyed fingerprint of the PIN, never the PIN; the key is created on the device and cannot be exported. Five wrong PINs block offline sign-in for 5 minutes. A PIN the server refuses is forgotten.
  - A changed PIN or a deactivated user is only known to the till once it is back online: until then the old PIN still works there, for up to 7 days.
  - Unless the till is shared, an open shift can only be resumed by its own cashier.
  - When the connection is back the cashier is signed in on the server first, then the sales are sent, so a sale is never recorded under somebody else. After a page reload the till asks for the PIN again. A shift started offline is opened from the time of the offline sign-in (`offlineSince` on `POST /sales/shifts`), never before the till's last shift ended.
- Offline sales older than `SALES_OFFLINE_MAX_HOURS` (default 72, REQUIRES VALIDATION against KRA/VSCU rules) are refused on sync.

## Receipt printing

Each till prints its receipts the way *Settings → Integrations → Receipt printer* says (set per business, branch or till):

| Connection | Use | Needs |
| --- | --- | --- |
| Print through the browser (default) | Any printer the computer knows | Nothing; the print dialog opens with the 58/80 mm layout |
| USB thermal printer | ESC/POS printer on a USB cable | Chrome or Edge (WebUSB) |
| Serial or Bluetooth printer | Serial / USB-serial printers, and Bluetooth printers paired as a COM port | Chrome or Edge on a computer (Web Serial); *Serial printer speed* from the printer's self-test page |
| RawBT app | Android tablets and phones (Bluetooth, USB or network printers) | The free RawBT app from Google Play |
| No printer | Receipts are not printed automatically | The *Print receipt* button still opens the print dialog |

- **Direct printing** sends ESC/POS commands, which every common thermal printer understands. Receipts follow *Receipts → Paper size* (58 mm: 32 characters, 80 mm: 48). The *Receipt logo* is turned black and white (dithered) when *Show on receipt → Logo* is ticked, and the printer draws the eTIMS QR itself. The logo is kept on the till, so offline receipts still carry it.
- **Set up a till:** till menu → **Printer** → **Choose printer** (USB or serial: the browser asks once and remembers the device) → **Print test page**. The test page shows the business name, the logo and a full line of characters, then cuts the paper.
- **If the printer cannot be reached** (unplugged, out of paper, another browser) the receipt opens in the print dialog instead, so a receipt is never lost, and the till says why.
- Reprints from *Return / reprint* print `*** COPY ***`. The back office (*Sales*) prints through the browser.
- Code: `frontend/modules/sales/printer/` (ESC/POS writer, logo raster, transports, receipt layout) and `frontend/modules/till/components/PrinterModal.tsx`.

### Cash drawer

- *Settings → Integrations → Cash drawer → Plugged into the receipt printer* (per business, branch or till). The drawer is wired to the printer's drawer port, so it needs a direct receipt printer (USB, serial or RawBT).
- The drawer opens when a sale **took cash** (a cash payment above zero, including the cash part of a split payment), before the receipt prints. It never opens for a reprint, or for a sale paid only by M-PESA, card or on account.
- **Test drawer** (till menu → *Printer*) is for the **owner only** (permission `sales.drawer.test`; not admins or Tessera support). The API refuses it when the till has no drawer and writes `sales.drawer.tested` to the audit log before the drawer opens. On an existing database, run `php artisan db:seed --class="Modules\Authorization\Database\Seeders\AuthorizationDatabaseSeeder"` once to add the permission to the Owner role.
- Opening the drawer without a sale from the sales screen (*Open drawer* quick button, *Open cash drawer without a sale* approval) is still *Coming later*.

## Sharing receipts by link

- **Share receipt** on the till's *Sale complete* screen (online sales only) and on a sale in *Sales* (permission `sales.view` at that branch) makes a private link such as `https://<your Tessera>/r/<48 random letters and digits>`. Send it on WhatsApp (the button opens WhatsApp with the message ready) or copy it into an SMS or email.
- The link opens the receipt **without signing in**: what the paper receipt shows (business, branch, licence line, the payment number and contact lines from *Settings → Receipts*, lines, promotions, payments and change, VAT, the eTIMS invoice and QR) and nothing else. It never shows database ids, costs or margins, approvers, return reasons, M-PESA or card references, or the cashier's name unless *Receipts → Show on receipt → Cashier name* is ticked. The page is not indexed by search engines and sends no referrer.
- **Security:** only the SHA-256 hash of the token is stored (`sale_receipt_links`, append-only by a DB trigger), so even the database cannot rebuild a link. Each share makes a new link. Opening links is limited to 20 a minute per address (`throttle:receipt-link`). Every link made (`sales.receipt_link.created`) and every open (`sales.receipt_link.opened`, with the visitor's address) is in the audit log.
- A link cannot be switched off once sent: share it only with the customer. An offline sale gets its link after it reaches the server.

## PDF exports (A4)

- **Reports:** every report has **Download PDF** next to *Export CSV* (permission `reports.export`; both are logged as `reports.exported` with the format). The PDF shows exactly the columns on screen: cost of goods, gross profit and margin appear only for users with `reports.profit.view`. Long reports stop at 2,000 rows (the PDF says so; the CSV has them all). More than 7 columns prints landscape.
- **Statements:** *Customers → customer → Credit account → Statement* and *Purchasing → Supplier accounts → Statement* have a **PDF** button for the dates chosen (same permissions as the statement; each download is logged as `customers.statement.downloaded` / `purchasing.statement.downloaded`). Customer statements show the balance due, credit limit and what is still available.
- **Letterhead:** the business name (*Branding → Business display name*), legal name, address, phone, email and KRA PIN (*Settings → Business*), the *App logo* (PNG or JPEG) and the *Primary colour*. Every page has who generated it, when, and "Page x of y".
- Rendered on the server with `barryvdh/laravel-dompdf` (pure PHP, no system binaries); the shared layout is `backend/app/Services/BrandedPdf.php` and `backend/resources/views/pdf/document.blade.php`. *Print* still prints the screen as before.

## Loading a shop's product list

For onboarding, a whole price list can be loaded from a CSV instead of typing each product in *Products*:

```bash
php artisan catalogue:import-products products.csv --user=owner@shop.co.ke            # dry run: shows what would happen, saves nothing
php artisan catalogue:import-products products.csv --user=owner@shop.co.ke --commit   # saves
```

Columns (header row): `category` (a category name as in *Products*, e.g. `Blended Scotch`, `Beer`), `product` (name without the size, e.g. `Jameson`), `size_ml`, `container` (`bottle`, `can`, `box`…; default bottle), `retail_price` (KES, e.g. `2310` or `2,310.00`), and optionally `brand`, `sku` (made from the name and size when empty), `tax_code` (default `B`, VAT 16%), `abv` and `image` (a photo file in the folder given with `--images=<folder>`; it goes on products that have no photo yet, after the rows are saved). Rows with the same product name become sizes of one product.

To copy one shop's products into another (for example into a demo), write them out with `php artisan catalogue:export-products products.csv --images=photos`. It is read-only and writes exactly these columns: active products and sizes with their shop-wide selling price, and each product's photo as `<product id>.webp`. Buying prices, stock, sales, customers and staff are never included. Then load the file in the other shop with `catalogue:import-products products.csv --images=photos …`. Add `--new-only` to add only the products and sizes the shop does not have yet and leave the prices of the ones it has alone.

It goes through the same validation, services and audit trail as the Products screen, recorded under `--user`. An existing product (same name) gets the new sizes; an existing size gets a price change only if the price differs. Prices follow maker–checker: applied at once when `--user` may approve prices (Owner), otherwise pending in *Products → Prices*. Any bad line stops the whole load and nothing is saved. The dry run also lists new names that look like products the shop already has (*Jameson* against *Jameson Irish Whiskey*): use the shop's existing name in the file when it is the same drink. In Docker, copy the file into the container first (`docker compose cp products.csv app:/tmp/`) and run the command with `docker compose exec -w /var/www/tessera/backend app php artisan …`.

A supplier's price list (what the shop **pays**) goes in separately, and only for items the shop already has:

```bash
php artisan purchasing:import-supplier-prices prices.csv --supplier="Epasha Wines and Spirits" --user=owner@shop.co.ke [--commit]
```

Columns: `product` (the shop's product name), `size_ml`, `cost_price` (KES), and optionally `container` (default bottle) and `supplier_code`. Each match is recorded as that supplier's last cost for the item (*Purchasing → Suppliers*; it prefills purchase orders to them). Products and selling prices are never changed. Lines for items the shop does not have are listed and skipped, with the shop's similar names as hints. The supplier must already exist in *Purchasing → Suppliers*; one audit entry records the import.

## Nightly stock ledger check

Stock on hand (`stock_balances`) is a projection of the append-only stock ledger (`stock_movements`), updated in the same transaction as every movement. Every night at **23:30** the scheduler runs:

```bash
php artisan inventory:check-ledger
```

It compares each balance with the sum of its movements, both ways (a balance with no movements, movements with no balance row). If everything agrees it prints *All stock balances agree with the stock ledger.* and exits 0. Otherwise it lists each difference (branch, location, SKU, item, balance, ledger) and **exits 1**, so cron or CI can catch it, and the owners get an alert (*Stock ledger check*, always on, once a day) linking to the stock ledger. A difference means data was changed outside Tessera: ask Tessera support before any stock count. Run it by hand at any time; it only reads.

## Cash control

- **Cash drops:** during a shift the cashier moves excess notes to the safe from the till menu (*Cash drop to safe*); a manager witnesses it with their PIN. A drop can never exceed what the drawer should hold, and drops are append-only.
- **Closing:** a blind count by note and coin (KES 1,000 … KES 1). Expected cash = opening float + cash sales − cash refunds − drops to the safe.
- **Differences:** if the count is over or short, the cashier must say why before signing out.
- **Sign-off:** every closed cash-up waits for a manager in *Sales & Shifts → Shifts & cash-ups* (the dashboard shows how many). A difference needs the manager's note, and nobody can sign off their own cash-up — unless Tessera support has switched on *Settings → Staff → Owners and Tessera support may approve their own work* (setting `approvals.owner_self_approval`, off by default, level T). For an owner-run shop it lets owners and Tessera support approve their own adjustments, counts, transfers, purchase orders, supplier returns, expenses, cash-ups and till PIN approvals; every other role still needs a second person (`Modules\Authorization\Services\ApprovalPolicy`).

## Settings

**Administration → Settings** (owner, admin, branch manager; Tessera support for platform items). The registry in `backend/Modules/Settings/app/Support/SettingsRegistry.php` defines every setting: its screen, type, default, who may change it and at which scopes. The screen and the API validation are generated from it.

- **Scopes:** a value set on a till beats its branch, which beats the business, which beats the default. Branch managers change their own branch and tills.
- **History and undo:** every change is logged (`setting_changes`, append-only) and written to the audit trail; secrets are stored encrypted and shown as `••••last4`.
- **Presets:** applying an industry preset previews the changes and keeps the owner's own changes unless they tick *Also replace my own changes*.
- **Branding:** primary and accent colours (custom colours must keep white text readable), logo, receipt logo, app icon, login page style, background and welcome text apply live. The login defaults to a centred card over *Shop photos*: three Tessera photos (spirits back-bar, wine shelf, butchery) that change daily under a navy brand overlay. *Uploaded image* uses the owner's own photo instead; *Bottle shelf* and *Mosaic pattern* remain, as does *Split screen*. The photos are Unsplash License images credited in `frontend/public/login/CREDITS.md`.
- **What they drive:** the till gets its rules through `GET /organisation/till-context` (`Modules\Sales\Services\TillPolicy`) and the API re-checks them on every sale: invoice prefix (locked after the first sale), discount limit per role, approvals (price change, big discounts, removing items, refunds), selling below zero stock, accepted payment methods and order, split payments, cash rounding (`sales.rounding_cents`), STK Push on/off, eTIMS per branch (sales outside eTIMS are `not_required`), sell by tot, categories sold per branch, favourites, layout, touch mode, quick buttons, age check, receipt layout and printing, blind cash-up, allowed cash variance, low-stock default level, password length and dashboard tiles per role.
- Settings for features not built yet are shown with **Coming later** and change nothing.

## Sign-in security

- **Two-step login (TOTP):** required for owners, admins and Tessera support while *Settings → Staff → Two-step login* is on. Only Tessera support can switch it. The first sign-in sets it up (QR code, then 8 one-time recovery codes). Anyone can turn it on from the account menu. Lost phone: sign in with a recovery code, or an administrator uses *Users & roles → Reset two-step login* (only Tessera support can reset a Tessera support account). Secrets are stored encrypted, recovery codes hashed, and a code cannot be used twice.
- **Passwords:** *Change password* in the account menu. A password set by an administrator, or older than *Password expiry*, must be changed before the back office works again.
- **Back-office timeout:** signed out after *Back office signs out after (minutes idle)* (default 30), enforced by the API (`Modules\Auth\Http\Middleware\EnforceSessionSecurity`). Computers where *Keep me signed in* was ticked are exempt.
- **Till lock:** after *Till locks after (minutes idle)* (default 2, per branch or till; not while taking payment or while offline) or *Lock screen* in the till menu. The sale in progress is kept; the API refuses everything but unlocking. The cashier unlocks with their PIN, or a branch manager with theirs (logged with the manager as approver).

## Credit accounts and supplier payments (Phase 2)

- **Switch on** *Settings → Payments → Customer credit*, then open an account on the customer's page (*Credit account → Open credit account*: limit and payment terms; permission `customers.credit`, Owner/Admin/Accountant). A limit of 0 puts the account on hold.
- **Till:** pick the account customer, then **On account** (full or split). Over the limit a manager approves with their PIN — or every time, per *Credit sale approval*. Offline tills never take credit. A return of a sale on account goes back to the account first, the rest in cash.
- **Balances are never stored:** a customer owes sales on account − returns to the account − payments; we owe a supplier invoices − payments − credit notes. Payments settle the oldest amounts first for the aging (0–30, 31–60, 61–90, 90+ days). Payments are append-only (DB trigger); a mistake is corrected with **Reverse**, which adds a reversal row.
- **Customer payments** (`customers.payments`: managers, accountant) are recorded at a branch and numbered `BRANCH-RCP-000001`. **Supplier payments** (`purchasing.pay`: owner, admin, accountant) are numbered `SP-000001`. A supplier's credit note for returned stock is recorded with its amount on the return (*Returns to supplier → Record*), once.
- Supplier invoices that do not match the goods received are shown **on query**: still owed, but check with the supplier before paying.
- Reports: *Receivables aging* and *Payables aging* (financial, as-at date, CSV).

## Notifications (Phase 2)

- **Alerts** (switch each on or off in *Settings → Notifications*): low stock (when a sale takes an item to or below its reorder level, plus a nightly digest at 06:00), large refund (from *A refund is "large" from*, default KES 5,000), cash variance (a cash-up outside the allowed variance), eTIMS failure (KRA refused an invoice, or invoices waiting over an hour), and the owner's end-of-day summary at *Daily report time* (default 21:00). *Offline M-PESA not confirmed* and the nightly *Stock ledger check* cannot be switched off.
- **Who gets them:** the bell in the header shows each alert to everyone who can act on it at that branch (e.g. managers and storekeepers for low stock); owners get everything. The bell's polling does not keep an idle session alive.
- **SMS / WhatsApp / email** go to owners (phone and email from *Users & roles*), per *Channels*. Email uses Laravel mail (`MAIL_MAILER`, `log` in development). SMS and WhatsApp use the `log` driver (`NOTIFY_SMS_DRIVER`, `NOTIFY_WHATSAPP_DRIVER`): messages are written to the server log, not delivered, until a provider (e.g. Africa's Talking) and a registered sender ID are set up. *Administration → Messages sent* lists every message and marks demo ones.
- The scheduler runs `notifications:run` every minute (daily summary, eTIMS waiting, sending the outbox) and `notifications:low-stock` nightly — keep `php artisan schedule:work` running in development. `php artisan notifications:run --summary-now` sends today's summary straight away.

## Promotions (Phase 2)

- **Catalogue → Promotions → New promotion**: e.g. *Buy 6 wine, 10% off* (category Wine, minimum 6 — any mix of wines counts) or a *happy hour* (tots, KES 50 off each, 17:00–19:00, Friday and Saturday). A manager's promotion waits for the owner's approval (`catalogue.promotions.approve`, owners only); the owner's own is approved as it is saved. An approved promotion is never edited: **End now** and set up a new one.
- **At the till** the best promotion per line is applied automatically and shown under the line and on the receipt; a cashier's discount can come on top within their limit. Lines at a changed price or at the wholesale price get none. The API re-prices every sale with the same rules (`Modules\Catalogue\Support\PromotionEngine`, mirrored in `frontend/modules/till/promotions.ts`), stores the promotion and its discount on the sale line, and sends promotion + discount to eTIMS as the line discount.
- **Loyalty points** are not built: the requirements list them as future/optional, needing customer consent and a check that Kenyan alcohol-promotion rules allow them (REQUIRES VALIDATION).

## Expenses and licences (Phase 2)

- **Expenses** (menu *Expenses*): record money spent from petty cash, the bank or M-PESA; a manager with `expenses.approve` at that branch approves it — never their own (branch managers, admins, owners; accountants record). Approved expenses are never edited (DB trigger): **Reverse** adds a negative entry. Numbers look like `MAIN-EXP-000001`.
- **Cash paid out of a till** (till menu → *Pay out cash*): a manager witnesses it with their PIN; it counts as approved and comes off the cash the drawer should hold at cash-up (expected cash = float + cash sales − refunds − drops − payouts).
- Report: *Expenses (petty cash)* (financial). The dashboard shows expenses waiting for approval.
- **Licences & permits** (*Compliance → Licences & permits*, managed with `compliance.manage`): liquor licence, single business permit, fire and health certificates… per branch, with expiry. **Renew** adds a new entry and the old one stays as history. Alerts go out 60 and 30 days before expiry and when expired (*Settings → Notifications → Licence expiry*, checked nightly with the low-stock digest). A licence marked *Print on receipts* prints its current number on till receipts. This is a reminder only: which licences apply and whether receipts must show them REQUIRES VALIDATION with the county.

## Licensed trading hours (Phase 2)

- *Settings → Sales screen → Industry features*: switch on **Licensed-hours lock** and enter **Licensed hours** from the branch's liquor licence. Each day can have up to three periods. An end time before the start runs past midnight (Fri 17:00–02:00). A day with no periods means no alcohol sales that day. Both settings can differ per branch. The lock does nothing until the hours are entered.
- Outside the hours, the till shows a banner saying when sales open again and refuses alcoholic items. The server also refuses the sale (`errors.licensedHours`). Items recorded with **0% ABV** (soft drinks, mixers) and returns are not affected. A product with no ABV counts as alcohol.
- An offline sale made outside the hours has already happened, so it is recorded and flagged in the audit log (`sales.sale.outside_licensed_hours`).
- The hours follow the Tessera server clock (`APP_TIMEZONE`, default Africa/Nairobi). Public holidays are not handled separately: enter the stricter hours when a holiday falls. County rules differ, so the hours to enter REQUIRE VALIDATION against each licence.
