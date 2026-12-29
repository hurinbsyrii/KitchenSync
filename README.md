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

| Route                           | Purpose                                                                                            |
| ------------------------------- | -------------------------------------------------------------------------------------------------- |
| `/`                             | Product homepage                                                                                   |
| `/register`, `/login`           | Company owner registration and account sign-in                                                     |
| `/auth/callback`, `/onboarding` | Email confirmation and workspace setup                                                             |
| `/dashboard`                    | Stock summary, orders, restaurant publishing, table QR codes, team access, and demand baseline     |
| `/workspace`                    | Redirects signed-in staff to `/dashboard`                                                          |
| `/employees/new`                | Owner creates employee accounts with temporary passwords                                           |
| `/employees/invite`, `/invite`  | Employee invitations and acceptance                                                                |
| `/suppliers`                    | Supplier directory and contacts; owner-managed                                                     |
| `/preparation`                  | Prepare rice, sauces, and soup in batches; track prepared portions, expiry, waste, and corrections |
| `/inventory`                    | Ingredients, batch quantities and expiry, waste, and kitchen usage                                 |
| `/inventory/receive`            | Receipt OCR, manual deliveries, confirmation, and delivery history                                 |
| `/customer`                     | Restaurant menus, customer accounts, guest ordering and order history                              |

Database-backed business pages require a verified account and an active company membership. Owner-only writes are enforced by both the API and the database. Customers can order from any published restaurant. Owners can download one dine-in QR code per table from Dashboard > Tables.

Owners and active employees can toggle **Accept customer orders** ON/OFF in the
dashboard. OFF keeps the menu visible but disables new customer orders, including
orders from existing carts. Existing orders can still be processed. Existing
databases need migration `202611170005_kitchen_availability.sql`; see
[Kitchen open/closed setup](docs/BACKEND_SETUP.md#kitchen-openclosed-toggle).

The order backend calculates prices and service charges. Accepting a database order in the workspace consumes its saved ingredient requirements from unexpired batches, earliest expiry first, in one transaction. Request IDs prevent duplicate receipts, orders, and waste submissions. The deduction simulator remains a preview.

## Customer visits

Choose **Continue with Telegram** to create an account or sign in, and allow
Telegram to share your Malaysian mobile number. Use the same Telegram account
on any device to see your orders and completed invoices. **Account** lets you
edit your name and address or sign out. Your phone number is managed in
Telegram. Your current restaurant, table link and cart stay with you.

To keep older guest or phone orders, sign in on the original browser while
you still have the visit. Open **Account → Link earlier orders**. Only the
active guest visit and earlier phone history with its browser key can be
linked. Linking moves the orders into the account and retires the old access key.

Restaurant owners can manage daily expiry digests and two-hour prepared stock
alerts in **Restaurant settings → Expiry emails**. Follow the
[activation steps](docs/BACKEND_SETUP.md#customer-accounts-and-expiry-emails)
to install the migrations, configure authentication and enable delivery.

**Continue as Guest** starts a new visit with an empty cart and order history.
Refreshing or navigating within that visit keeps its current cart and orders.
Guest order records remain available to the kitchen after the customer leaves.

The saved cart is local to the browser and verified account. Each table visit
has a fresh access key. Leaving a visit preserves the staff workspace session.

Run `npm.cmd run test:customer` with `KITCHENSYNC_TEST_BASE_URL` set to a running
development server to verify these flows with mocked API data.

## Dining table bills

Customers can place multiple orders in the same table visit. After every order
has been served or closed, the bill adds up the unpaid orders across the table.
Customers can order more or continue to counter payment, FPX bank links, or
DuitNow QR. Starting payment locks the visit for new orders. Owners manage the
QR and receiving account under Dashboard → Settings → Payment settings. Staff
use **Mark paid** in the Awaiting payment column to settle the entire balance.
e-Invoices remain available per order.

Existing databases need the payment migrations in order:
[`202612070002_restaurant_payment_settings.sql`](supabase/migrations/202612070002_restaurant_payment_settings.sql)
then [`202612080001_order_payment_details.sql`](supabase/migrations/202612080001_order_payment_details.sql)
and [`202612080002_dining_table_bills.sql`](supabase/migrations/202612080002_dining_table_bills.sql).

## Downloadable e-Invoices

Completed customer orders have a **View e-Invoice** button in order history,
below order details, and on the staff Orders screen. It opens a compact preview
of the generated PDF with a separate **Download PDF** button. Table visits show a completion dialog
with the amount due for dine-in visits. Staff select **Mark paid** on each served
order in **Active orders** after collecting payment. When the amount due is
settled, the pop-up offers the e-Invoices and **Finish visit**. Finishing clears
guest access and starts the next customer entry. Verified customers can reopen invoices in Orders on other devices.

Apply [the counter-payment migration](supabase/migrations/202611240001_counter_payments.sql)
after the invoice migration to enable this flow on an existing database.

Existing databases must apply
[`202611210001_order_invoices.sql`](supabase/migrations/202611210001_order_invoices.sql)
after the earlier migrations. It snapshots seller/buyer details, order items,
stored charges, MYR totals, an issue date, and a unique invoice number when the
order becomes `COMPLETED`. Existing completed orders receive an invoice issued
when this migration runs. Later menu/company edits do not change issued invoices.
Only the order's customer/visit or active staff from its company can download it.
These are KitchenSync PDF invoices; there is no LHDN MyInvois submission.

Run `npm.cmd run test:invoices` for PDF totals, text, pagination, and rendered
previews; `npm.cmd run test:database` covers invoice ownership and snapshots.

## Receipt scanning

Set the server-only `GEMINI_API_KEY` to enable Gemini receipt extraction. The default model is `gemini-3.5-flash-lite` and can be changed with `GEMINI_RECEIPT_MODEL`. Signed-in workspace staff can send a JPG, PNG, or PDF of up to 4 MB to Gemini for extraction. Staff review and edit the resulting draft before confirmation creates stock batches.

Without a key, when Gemini is unavailable, or for files over 4 MB, the browser uses Tesseract.js and PDF.js. On-device scanning supports files up to 8 MB and PDFs of up to five pages. Install, dev, and build scripts prepare the fallback assets in `public/receipt-ocr/`.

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

The workspace demand estimate currently uses a daily-average baseline from actual accepted orders. Online payments, cloud receipt-file storage, public reviews, and trained forecasting are not connected. Deployment configuration and remaining integrations are documented in [Backend setup](docs/BACKEND_SETUP.md).

## Cook ahead and cook on demand

Use **Kitchen preparation** to turn raw ingredients into prepared portions.
Menu recipes can combine prepared rice with raw chicken cooked on demand.
Preparation deducts raw ingredients; order acceptance deducts the prepared
portions and remaining raw ingredients once. Availability accounts for shared
stock, expiry, and pending orders. Menu quantities are optional sales limits.
Existing databases need `202611180001_kitchen_preparation.sql` before using this
feature. See [Kitchen preparation setup](docs/BACKEND_SETUP.md#kitchen-preparation-and-mixed-recipes).

## Trace Orders database

For an existing database, apply
`supabase/migrations/202611200001_trace_orders.sql` after the preceding
migrations. Use `supabase/setup.sql` only for a new database. The employee-only
`/trace-orders` page reads incoming, active, and completed orders through
`GET /api/backend/trace-orders` and saves progress through
`POST /api/backend/trace-orders/actions`. The read endpoint combines all visible
statuses from the same `ks_workspace()` source used by Orders with saved kitchen
progress from `ks_trace_orders()`. Confirmed/preparing orders appear under
**In progress**, ready orders under **Ready to serve**, and served orders under
**Completed** alongside dishes awaiting their final serving check. Pending requests appear under **Needs review**
and link back to Orders for acceptance; preparation actions stay disabled until
acceptance. This connection requires no additional database migration. The page
refreshes every five seconds and on window focus; progress survives a refresh.
There is no sample-order fallback. Network retries reuse the original request
ID so an interrupted response cannot accidentally complete another portion.
In **Ready to serve**, employees press **Order served** once all food reaches
the table. This uses the existing `orders/status` completion endpoint and keeps
the served order under **Completed** and in Orders history without another migration.

### Employee functions

Both functions require an active **employee** membership. Owners, customers,
deactivated employees, and employees from another company cannot use them to
read or change this company's kitchen orders.

- `ks_trace_orders()` returns accepted customer orders in oldest-first order,
  including table, saved item names/prices, quantities, completion counts, and
  original totals. Pending, rejected, served, and internal recipe deductions are
  excluded. Reads do not enroll orders in tracking or change their status.
- `ks_trace_order_action(p_request_id, p_order_id, p_action, p_item_id, p_expected_completed)`
  changes one order and returns its current kitchen data. Create a UUID for each
  intended action and reuse it when retrying that action.

Actions:

1. `complete_portion`: send the line's **id** from `ks_trace_orders()` and its
   currently displayed `completedQuantity`. Exactly one portion is completed.
   A stale count is rejected, preventing two employees from unintentionally
   completing two portions from the same displayed count. The order becomes
   `PREPARING`, with kitchen stage `progress`.
2. `complete_order`: omit item/count arguments. Every portion must already be
   complete. Records completion time and employee, changes kitchen stage to
   `completed`, and keeps the public order `PREPARING` until the final check.
3. `ready`: omit item/count arguments. Requires the saved kitchen-completed
   milestone, changes the existing order status to `READY`, and returns stage
   `ready`. Existing customer order tracking sees the same status.

The existing `ks_order_status(..., 'COMPLETED')` closes a served/collected order.
This is separate from the kitchen's `complete_order` action. History retains the
portion counts, completion employee/time, and action audit records.

### Compatibility and stock

The first successful kitchen action enrolls an order by setting
`kitchen_started_at`. Once enrolled, the existing status RPC also rejects an
attempt to mark it Ready before all portions and the kitchen-completed milestone
are saved. Untracked orders retain the existing Orders workflow during this
database-only rollout. Historical Ready orders display fully completed portions
without inventing a completion employee/time or rewriting their stored history.

Portion completion, kitchen completion, and readiness never deduct or return
stock. Ingredients remain deducted by the existing order acceptance transaction.
This migration does not introduce cancellation or automatic stock refunds.

Direct client writes are not granted. Actions use the existing company/order
lock ordering, validate company membership, record request payloads, and reject
reuse of request IDs for another action or employee. A failed action rolls back
without changing counts, milestones, or stock.

### Trace Orders verification

`node --test tests/trace-orders.test.mjs` runs against disposable PGlite
databases, including migration upgrades, employee permissions, retry/stale count
checks, progress transitions, legacy compatibility, and inventory preservation.
`npm.cmd run test:database` runs all database suites, including Trace Orders.
