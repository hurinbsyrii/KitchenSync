# KitchenSync

F&B ordering and stock planning application built with Next.js, TypeScript, and Supabase PostgreSQL/Auth.

The backend implementation and database migrations are present. Follow [Backend setup](docs/BACKEND_SETUP.md) for database setup and verification. The general installation guide is [SETUP.md](SETUP.md).

## Run locally

Use Node.js 22.14.0 and npm 10. From this directory:

```powershell
npm.cmd ci
npm.cmd run dev
```

Set `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_SUPABASE_URL`, and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` in the ignored `.env.local` file. The service-role key is not needed for the implemented workflows.

## Application

| Route                           | Purpose                                                                                                                     |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `/`                             | Product homepage                                                                                                            |
| `/register`, `/login`           | Company owner registration and account sign-in                                                                              |
| `/auth/callback`, `/onboarding` | Email confirmation and workspace setup                                                                                      |
| `/dashboard`                    | Stock summary, orders, menus/recipes, restaurant publishing, table QR codes, team access, expiry/waste, and demand baseline |
| `/workspace`                    | Redirects signed-in staff to `/dashboard`                                                                                   |
| `/employees/new`                | Owner creates employee accounts with temporary passwords                                                                    |
| `/employees/invite`, `/invite`  | Employee invitations and acceptance                                                                                         |
| `/ingredient/setup`             | Shared supplier and ingredient page; owner-managed                                                                          |
| `/preparation`                  | Prepare rice, sauces, and soup in batches; track prepared portions, expiry, waste, and corrections                          |
| `/inventory`                    | Receipt OCR, reviewed stock receipt confirmation, and saved history                                                         |
| `/inventory/deduction`          | Original sample deduction simulation; live order processing is under `/dashboard`                                           |
| `/customer`                     | Published restaurant menus, guest ordering, and order history                                                               |

Database-backed business pages require a verified account and an active company membership. Owner-only writes are enforced by both the API and the database. Customers can order from any published restaurant. Owners can download one dine-in QR code per table from Dashboard > Tables.

Owners and active employees can toggle **Accept customer orders** ON/OFF in the
dashboard. OFF keeps the menu visible but disables new customer orders, including
orders from existing carts. Existing orders can still be processed. Existing
databases need migration `202611170005_kitchen_availability.sql`; see
[Kitchen open/closed setup](docs/BACKEND_SETUP.md#kitchen-openclosed-toggle).

The order backend calculates prices and service charges. Accepting a database order in the workspace consumes its saved ingredient requirements from unexpired batches, earliest expiry first, in one transaction. Request IDs prevent duplicate receipts, orders, and waste submissions. The deduction simulator remains a preview.

## Customer visits

**Continue as Guest** starts a new visit with an empty cart and order history.
Refreshing or navigating within that visit keeps its current cart and orders.
Guest order records remain available to the kitchen after the customer leaves.

**Continue with Phone Number** restores that number's cart and order history
on the same browser. Each number has a separate browser profile; changing
between Guest and phone profiles does not merge their carts or orders.
The phone flow does not send an OTP and cannot restore data on a different
browser/device. Clearing browser storage removes access to these profiles.
Customer visits do not sign out the owner's or employee's workspace session.

Run `npm.cmd run test:customer` with `KITCHENSYNC_TEST_BASE_URL` set to a running
development server to verify these flows with mocked API data.

## Local receipt scanning

The scanner uses Tesseract.js and PDF.js on the device, with no cloud OCR key or per-scan charge. Images/PDFs stay in the browser. After review, confirmation sends the entered receipt fields to the database and creates stock batches.

Supported: JPG/JPEG, PNG, and PDF up to 8 MB, with PDFs limited to five pages. Review all OCR suggestions, units, prices, dates, suppliers, and expiry dates. Handwriting, skew, and unusual layouts can require manual correction. Missing values are not invented.

Install/dev/build scripts prepare the locked OCR/PDF assets in ignored `public/receipt-ocr/`. The old cloud scan endpoint returns HTTP 410. Gemini variables are unused.

## Checks

```powershell
npm.cmd run check
npm.cmd run test:database
npm.cmd run test:backend
npm.cmd run test:receipts
npm.cmd run build
npm.cmd run check:supabase
```

`test:database` runs PostgreSQL migration/security/transaction tests in an isolated PGlite instance. It does not modify the hosted database. `check:supabase` checks the configured project's catalog function without printing credentials. `db:bundle` regenerates the fresh-install SQL bundle.

## Layout

| Path                                          | Purpose                                                              |
| --------------------------------------------- | -------------------------------------------------------------------- |
| `src/app/api/backend/`                        | JSON API for accounts, workspace data, inventory, and orders         |
| `src/lib/backend/`                            | Validation, permissions, types, and browser API helper               |
| `src/lib/supabase/`, `src/proxy.ts`           | Cookie-based Supabase clients and session refresh                    |
| `supabase/migrations/`                        | PostgreSQL schema, RLS, transactional functions, and explicit grants |
| `supabase/setup.sql`                          | Generated single-transaction setup for a new database                |
| `src/components/customer/`                    | Customer menus, checkout, and order history                          |
| `src/lib/receipt*.ts`, `src/lib/inventory.ts` | Local OCR, parsing, validation, and receipt contracts                |
| `services/forecasting/`                       | Python FastAPI health service; future trained forecasting            |

The workspace demand estimate currently uses a daily-average baseline from actual accepted orders. Online payments, scheduled emails, cloud receipt-file storage, public reviews, and trained forecasting are not connected. Deployment configuration and remaining integrations are documented in [Backend setup](docs/BACKEND_SETUP.md).

## Cook ahead and cook on demand

Use **Kitchen preparation** to turn raw ingredients into prepared portions.
Menu recipes can combine prepared rice with raw chicken cooked on demand.
Preparation deducts raw ingredients; order acceptance deducts the prepared
portions and remaining raw ingredients once. Availability accounts for shared
stock, expiry, and pending orders. Menu quantities are optional sales limits.
Existing databases need `202611180001_kitchen_preparation.sql` before using this
feature. See [Kitchen preparation setup](docs/BACKEND_SETUP.md#kitchen-preparation-and-mixed-recipes).
