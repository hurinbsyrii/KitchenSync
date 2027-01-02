# KitchenSync backend setup

## Batch-specific kitchen promotions

For an existing database with migrations through 202701020002, run
[202701020003_batch_promotions.sql](../supabase/migrations/202701020003_batch_promotions.sql)
once in Supabase SQL Editor before deploying the new client. For a fresh
installation use the generated setup bundle.

Waste History sends one pending suggestion per dish. Replacing it requires
the timestamp of the previous suggestion. The owner selects **Use suggestion**
and saves in Menu to activate the batch. Orders reserve that batch for the
discounted portions. Staff confirm the order to deduct it, or reject a pending
order if it expires. Kitchen tickets use the last eight characters of the batch
ID shown in Inventory. Ordinary portions use earliest expiry first.

## Current status

The application code and SQL migrations implement the backend. Run `npm.cmd run check:supabase` to check the configured project. The customer interface uses published menus and the order backend. The deduction simulator uses sample data. Local PostgreSQL tests use a disposable PGlite database and do not modify Supabase.

## Finish the hosted setup

1. Open the KitchenSync project in Supabase and choose **SQL Editor → New query**.
2. Paste the entire contents of `supabase/setup.sql` and run it once. This generated file installs all migrations in one transaction. Use it for this new KitchenSync database; do not rerun it against an already installed schema. It does not drop or overwrite existing tables.
3. In **Authentication → URL Configuration**, set **Site URL** to `http://localhost:3000` and add `http://localhost:3000/auth/callback` to the allowed redirect URLs.
4. Keep email verification enabled. Configure your own SMTP provider in Supabase to deliver to staff addresses outside your Supabase project team. Supabase's default test mail service restricts recipients to team addresses and has low sending limits. See [Supabase SMTP documentation](https://supabase.com/docs/guides/auth/auth-smtp).
5. Restart the app and run `npm.cmd run check:supabase`. It should report that the schema is available.

The configured variables are `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and `NEXT_PUBLIC_APP_URL`. The app uses the publishable key with the user's session. It does not require `SUPABASE_SERVICE_ROLE_KEY`. Never put an administrative key in a `NEXT_PUBLIC_` variable.

When deploying, replace `NEXT_PUBLIC_APP_URL` with the actual HTTPS origin and add the production callback URLs to Supabase. Invitation links use that origin. A localhost invitation is only usable on the machine running the app.

For an existing KitchenSync database, apply any pending migrations in filename order in the SQL Editor. If table ordering is already installed, apply `supabase/migrations/202611090001_receipt_matching.sql` before running the updated Inventory page. Set `NEXT_PUBLIC_APP_URL` to the deployed HTTPS origin before downloading QR codes for customers' phones.

Apply [`202612170001_batch_expiry_and_ingredient_supplier.sql`](../supabase/migrations/202612170001_batch_expiry_and_ingredient_supplier.sql) on existing databases to lock a saved ingredient's supplier. Enter expiry dates for new stock in **Receive stock**.

Apply [the Waste History migration](../supabase/migrations/202612170002_waste_history.sql) on existing databases before using the **Waste History** tab or recording expired stock through **Dispose all**. The migration records the reason as **Expired** for new disposals. Earlier waste entries without a saved reason appear as **Not recorded**.
Apply [the Waste History filters migration](../supabase/migrations/202612170003_waste_history_filters.sql) to enable ingredient, reason, and date filters across all pages of waste records. Date filters use Malaysia time.

## Forgot password with Gmail SMTP

Password recovery uses Supabase Auth. The same flow works on localhost and on
Vercel without a custom website domain. Gmail sends the reset email; the user
opens a one-time link and chooses a new password in KitchenSync. No Resend or
Supabase service-role key is required for this flow.

1. Enable Google 2-Step Verification for the Gmail sending account and create
   an [App Password](https://myaccount.google.com/apppasswords) for KitchenSync.
2. In Supabase **Authentication → Email → SMTP Settings**, enable custom SMTP.
   Use the Gmail address as the sender email and SMTP username, `KitchenSync`
   as the sender name, `smtp.gmail.com` as the host, port `465`, and the Google
   App Password as the SMTP password.
3. In **Authentication → URL Configuration**, set the Site URL to
   `https://kitchensync-k21.vercel.app` for the production project. Add
   `https://kitchensync-k21.vercel.app/reset-password` and
   `http://localhost:3000/reset-password` to the existing redirect URLs.
4. In **Authentication → Email → Templates → Reset password**, use this body so
   recovery works even when users open their email on a different device:

   ```html
   <h2>Reset your KitchenSync password</h2>
   <p>Choose a new password using the link below.</p>
   <p>
     <a href="{{ .RedirectTo }}?token_hash={{ .TokenHash }}">Reset password</a>
   </p>
   <p>If you did not request a password reset, ignore this email.</p>
   ```

5. In Vercel, set `NEXT_PUBLIC_APP_URL=https://kitchensync-k21.vercel.app`
   in the Production environment and redeploy the updated app. Keep
   `NEXT_PUBLIC_APP_URL=http://localhost:3000` in local development.

Gmail and Supabase impose sending limits. Keep the App Password inside the
Supabase SMTP configuration. See the [Supabase SMTP guide](https://supabase.com/docs/guides/auth/auth-smtp)
for details.

## First complete workflow

### Temporary menu sold out toggle

For an existing database, apply pending migrations in order through
`supabase/migrations/202612010001_menu_sold_out.sql`. Use the generated
`supabase/setup.sql` only for a new database.

Owners and active employees can switch **Temporarily sold out** **On / Off**
for each dish on **Menu & recipes**. Sold-out dishes stay visible and greyed out
on the customer menu. Add and checkout are blocked, and the database rejects
new orders from stale carts too. Customer pages refresh every five seconds and
on focus. The toggle preserves recipes, quantities, menu publication, and
existing orders. Switching the toggle off still respects stock and sales
limits. Run `node --test tests/preparation.test.mjs` to check database enforcement.

### Kitchen open/closed toggle

For an existing database, apply pending migrations in order through
`supabase/migrations/202611170005_kitchen_availability.sql` in Supabase SQL Editor.
Use `supabase/setup.sql` only for a new database.

Owners and active employees can use **Dashboard > Accept customer orders** to
switch the kitchen ON or OFF. Closing keeps the restaurant published and its
menu visible, disables customer Add/checkout controls, and rejects new orders
in the database, including requests from an older cart or table QR code.
Customer pages refresh kitchen availability every five seconds and on focus.
Existing orders can still be processed and saved-order retries remain safe.
Reopening restores ordering without changing individual menu availability or
remaining portions. Existing kitchens default to open after migration.

Run `npm.cmd run test:database` for the database enforcement checks. For the
desktop/mobile browser checks, start `npm.cmd run dev`, set
`$env:KITCHENSYNC_TEST_BASE_URL = 'http://localhost:3000'` in another PowerShell
terminal, and run `npm.cmd run test:kitchen`. These browser checks use mocked
API responses and do not change hosted data.

1. Register an owner at `/register`, verify the email, and sign in. Workspace creation happens after verification. `/onboarding` retries setup if confirmation happened before the schema was installed.
2. Add a supplier in `/suppliers` and an ingredient in `/inventory`. All quantities use the ingredient's selected unit. Changing an existing ingredient's measurement is blocked; create a new ingredient instead.
3. At `/inventory/receive`, scan a receipt locally or enter it manually. Check the supplier and choose an existing ingredient, create a new one, or skip each line. Fill in missing details such as expiry dates and confirm. The app adds stock to the chosen ingredients and remembers scanned names for that company's supplier. Receipt images and PDFs stay on the device.
4. In `/dashboard → Menu`, add a menu item, a price, and ingredient quantities per serving. Save it as available.
5. In `/dashboard → Settings`, enter the restaurant details and publish it.
6. In Dashboard > Tables, add a table and download its QR code. Scan it to open the restaurant menu with the table selected, then submit a dine-in order as a guest.
7. In `/dashboard → Orders`, staff can accept database orders. Acceptance deducts the saved recipe snapshot from unexpired stock, earliest expiry first; insufficient stock rolls the transaction back.
8. Refresh inventory to verify saved receipt and stock data.
9. Create an employee at `/employees/new` while signed in as the owner. The employee account is linked to the owner's company; share the temporary password privately. If email confirmation is enabled, sign-in requires confirmation first. Existing accounts can instead accept an invitation at `/employees/invite`. Deactivate/reactivate employees in Workspace → Team. A forced password change is not yet implemented.

## Implemented behavior

- Supabase email/password business accounts, email verification callback, session refresh, and authentication API endpoints. Customers can sign in with Telegram using their verified mobile number, save a profile and access order history, or continue as guests.
- Company membership and owner/employee permissions. Customers may order from multiple restaurants; they are not assigned to a restaurant's staff membership.
- Supplier and ingredient CRUD with company-scoped foreign keys. Historical stock/recipe references prevent destructive deletion of linked records.
- Transactional receipt confirmation, stock batches, movements, expiry-aware allocation, and waste records.
- Restaurant publishing, menu and recipe management, database-calculated prices and 5% service charge, guest/account order history, and staff acceptance/rejection.
- Receipt, order, and waste request IDs make retrying a submission safe. Recipe and price snapshots protect already-placed orders from later menu edits.
- A daily-average ingredient demand baseline from accepted orders over up to 28 calendar days, including days without orders. It is not a trained machine-learning forecast.

Guest requests use a random 256-bit capability in the visit header. The
API hashes the token before sending it to the order database. Each explicit
guest entry starts a new visit. Verified customer requests include the account
ID and a fresh visit token. The server checks the Supabase user and the
mobile number verified by Telegram using a dedicated HttpOnly cookie before loading account data.
A workspace login cannot replace customer verification.

## Customer accounts and expiry emails

Apply the following migrations after all preceding ones. For a new database,
the generated `supabase/setup.sql` already includes them.

1. [Customer history](../supabase/migrations/202612290001_customer_history.sql) enables linking a prior visit from Account. The customer must have the visit token. The database changes ownership and retires the old order key in one transaction.
2. [Expiry emails](../supabase/migrations/202612290002_expiry_email.sql) installs owner preferences, service-role delivery functions and a private record of sent reminders.
3. [Telegram customers](../supabase/migrations/202612290003_telegram_customer.sql) requires a mobile number verified by Telegram before earlier orders can be linked. Apply it even if the first two are already installed.

### Enable Telegram customer accounts

Telegram Login is free and shares a verified phone number, so no SMS provider
is needed. The Supabase **Phone** provider stays disabled. Staff accounts
continue to use their existing sign-in flow.

1. In Telegram, open the verified **@BotFather** app, select the login bot and
   open **Login Widget**. Switch it to **OAuth 2.0 / OpenID Connect Login**.
   This permanently replaces the older widget for that bot. Add
   `https://YOUR-PROJECT.supabase.co/auth/v1/callback` to the Allowed URLs,
   then copy the Client ID and Client Secret.
2. In Supabase **Authentication → Sign In / Providers → Custom Providers**,
   create an OIDC provider with these values:

   | Setting                   | Value                        |
   | ------------------------- | ---------------------------- |
   | Identifier                | `custom:telegram`            |
   | Issuer URL                | `https://oauth.telegram.org` |
   | Scopes                    | `openid`, `profile`, `phone` |
   | Allow users without email | On                           |

   Then run `npm run setup:telegram`. It uses the service-role key in
   `.env.local` to allow the `phone_number` and `phone_number_verified` claims,
   which the dashboard form does not offer. Without this step Supabase discards
   the phone number and no customer can sign in.

3. In **Authentication → URL Configuration**, add
   `http://localhost:3000/auth/customer` and
   `https://YOUR-HOST/auth/customer` to the allowed redirect URLs.
4. At `/customer`, select **Continue with Telegram** and approve sharing the
   number. Place an order, then sign in with the same Telegram account on a
   second device and open Orders. Verify that a different Telegram account and
   a new guest visit have separate histories.
5. On the original browser, **Account → Link earlier orders** transfers guest
   orders or the old local phone profile when its random token is still present.
   A phone match alone cannot unlock older orders.

### Activate scheduled delivery

Supabase Cron starts each run and Gmail sends the emails. Both are free and
neither needs a custom domain.

1. Create a Google [App Password](https://myaccount.google.com/apppasswords)
   for the sending Gmail account, which needs 2-Step Verification.
2. In the Vercel project's Production environment, set:

   | Variable                    | Value                                        |
   | --------------------------- | -------------------------------------------- |
   | `GMAIL_USER`                | The sending Gmail address                    |
   | `GMAIL_APP_PASSWORD`        | The App Password                             |
   | `CRON_SECRET`               | A long random value (`openssl rand -hex 32`) |
   | `SUPABASE_SERVICE_ROLE_KEY` | Supabase **Project Settings → API Keys**     |
   | `EXPIRY_EMAIL_ENABLED`      | `true`                                       |

   Redeploy to apply them.

3. Open [`schedule-expiry-emails.sql`](../supabase/schedule-expiry-emails.sql)
   in the Supabase SQL Editor, replace the app URL and cron secret, and run it.
   The secret is kept in Supabase Vault. Don't commit the edited values.
4. Check what is waiting without sending anything:

   ```bash
   curl -X POST -H "Authorization: Bearer YOUR-CRON-SECRET" "https://YOUR-HOST/api/cron/expiry?kind=daily&preview=1"
   ```

   Use `kind=test` instead to email made-up stock to `GMAIL_USER` only.

5. In **Restaurant settings → Expiry emails**, configure the owner’s digest,
   prepared alerts and employee copies. The daily digest defaults to on.
   Employee copies and prepared alerts default to off. Only active members
   with confirmed email addresses receive reminders.

The digest runs daily at 08:00 in Kuala Lumpur, with retries at 08:20 and 08:40.
It groups unsent reminders by restaurant and recipient, using the same 7-, 3-
and 1-day windows as the inventory widget. Prepared stock checks run every 15
minutes and issue one additional warning within two hours of the use-by time.
Empty, exhausted, expired and undated batches produce no email. Sent reminders
are recorded and skipped by later runs. A reminder can repeat only if Gmail
accepts it but recording it fails.

Set `EXPIRY_EMAIL_ENABLED=false` and redeploy to pause all deliveries. Gmail
limits how many emails an account can send each day. Results of recent runs are
in the Supabase `net._http_response` table and the Vercel function logs.

## Security and implementation

Every business table has row-level security. Ordinary clients cannot insert/update/delete tables directly. Narrow `ks_*` database functions validate membership, derive the company from `auth.uid()`, and make transactional writes. Company-scoped foreign keys prevent links to another company's records. Functions use a fixed empty search path and explicit execution grants. Invitation hashes, guest capabilities, and recipe snapshots are not directly readable by clients.

All inventory mutations lock the company row, serializing stock changes within a company. This deliberately prioritizes correctness for the workshop application. Higher-volume deployments may need finer-grained locks and load testing.

The Next.js API validates JSON using Zod, checks the request origin for mutations, and verifies the user before staff operations. PostgreSQL enforces those permissions independently. The API never trusts submitted prices, company roles, or client-side identity labels.

## Verification

```powershell
npm.cmd run test:database
npm.cmd run test:backend
npm.cmd run test:receipts
npm.cmd run check
npm.cmd run build
npm.cmd run check:supabase
```

Database tests execute the real migration SQL in PostgreSQL via PGlite with an isolated mock `auth.users`/`auth.uid()` environment. They cover tenant isolation, write denial, cross-company references, email verification, invitation ownership, deactivation, receipt idempotency and rollback, server pricing, recipe snapshots, earliest-expiry deduction, insufficient stock rollback, expired stock rejection, waste retries, and secret-column access. They do not replace a hosted Supabase authentication/browser acceptance test after deployment.

Edit SQL under `supabase/migrations/`; regenerate the fresh-install bundle with `npm.cmd run db:bundle`. Once deployed, introduce new migrations rather than editing already-applied migrations.

## Remaining deployment work

- Apply the schema and configure the authentication redirect URLs and email delivery.
- Run the real two-company and customer/staff browser workflow against hosted Supabase.
- Configure hosting and production environment variables when ready to deploy.
- Online payments, platform-admin tools, public reviews, receipt-file cloud storage, and a trained forecasting model are not implemented. The existing Python forecasting service still only exposes its health endpoint. These integrations require separate product/deployment configuration; the app does not claim they are active.
- Public launch also needs production terms/privacy information, backup policy, and request/abuse limits beyond the database's per-guest order throttle.

Reference: [Supabase Next.js authentication](https://supabase.com/docs/guides/auth/server-side/creating-a-client), [redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls), [SMTP](https://supabase.com/docs/guides/auth/auth-smtp).

## Kitchen preparation and mixed recipes

For an existing database, run **only**
[`202611180001_kitchen_preparation.sql`](../supabase/migrations/202611180001_kitchen_preparation.sql)
in the Supabase SQL Editor. It is one transaction and preserves existing raw
ingredients, stock, recipes, orders, and menu sales limits. Fresh installations
use the regenerated `supabase/setup.sql` instead. Do not run the fresh-install
bundle against an existing database.

Open **Kitchen preparation** in the workspace sidebar:

1. An owner creates a component such as **Cooked rice**, with the raw ingredients
   needed for one portion. For 5 kg rice yielding 50 portions, enter 0.1 kg rice
   per portion. Prepared components cannot contain other prepared components.
2. Staff choose the component and planned portions. The form calculates the
   recipe amounts; staff can enter actual measured ingredient usage and actual
   yield. Select a future use-by time in **Malaysia time**, review, and confirm.
3. Confirmation consumes unexpired raw batches, earliest expiry first, and adds
   the actual prepared portions to a new batch. It records who prepared it,
   ingredient usage, planned/actual yield, and use-by time. It does not assume a
   safe shelf life: staff choose the appropriate time for their food and handling.
4. In **Menu & recipes**, mix raw ingredients and prepared components: chicken rice
   can require 1 prepared rice portion plus 0.2 kg raw chicken. Prepared component
   stock is measured in portions (`pcs` internally).
5. Leave **Calculate availability from stock automatically** enabled, or disable
   it to set a sales limit. Existing menu quantities become optional sales limits
   and continue counting down with orders; they no longer reserve unused stock.
   A limit does not create prepared portions or consume raw ingredients.

Availability is the smallest whole-number serving count supported by unexpired
stock, minus pending order recipe snapshots, capped by the optional remaining
sales limit. Different dishes share the same component balance. Catalog counts
are informative snapshots; placing an order rechecks the combined ingredient
requirements atomically under the company lock, so competing orders cannot
reserve the same portions. Pending orders reserve raw and prepared stock together.
Rejecting a pending order releases its reservation and restores its sales limit.
Accepting consumes the saved recipe requirements exactly once. Accepting chicken
rice consumes cooked rice and raw chicken, without deducting raw rice again.
Existing raw-only dishes use the same reservation checks.

Expired prepared batches remain in the ledger but cannot be ordered or consumed.
If a pending order's stock expires or is wasted, accepting the order fails without
partial deductions; staff must replenish stock or reject the order. There is no
post-acceptance cancellation transition: consumed food is not automatically
returned to stock. Prepared food does not automatically carry forward past its
use-by time.

**Prepared stock** supports **Record waste** (portions discarded) and **Correct
count** (actual remaining portions). Both require a reason and create ledger
entries. A correction changes the physical count only; it does not re-run the
preparation recipe or change expiry. Expired batches cannot be increased. Waste
may reduce stock reserved by a pending order because spoiled food must still be
recorded. **History** shows preparation runs and recent waste/corrections.
Raw receipts and raw-ingredient editing cannot create prepared stock. The dashboard
shows prepared batch use-by times and links to Kitchen preparation for waste
recording with a reason.

Owner-only component recipes, staff preparation/corrections, tenant foreign keys,
RLS, and narrow RPC grants protect these workflows. Preparation and adjustment
requests use stable UUIDs, so retrying an identical request cannot duplicate a
batch or correction. Changed payloads cannot reuse a saved request ID.

Validate with `npm run test:database`, `npm run check`, and, against a running dev
server, `KITCHENSYNC_TEST_BASE_URL=http://localhost:3000 npm run test:preparation`.
Browser tests use mocked API fixtures and temporary test pages, without creating
hosted stock or orders. PostgreSQL tests use isolated PGlite databases.

### Sales-limit prevention

After the kitchen preparation migration, existing databases must also run
[`202611180002_sales_limit_capacity.sql`](../supabase/migrations/202611180002_sales_limit_capacity.sql).
Owner menu forms and employee quantity forms reject a manual sales limit above
current unexpired, unreserved recipe capacity. The API refreshes workspace stock
before checking, and the database repeats the check under the company lock to
handle orders or preparation occurring while a form is open. Automatic mode
remains available without a manual limit. Zero is allowed to pause a dish.
Limits do not reserve ingredients; orders still recheck shared stock atomically.
If stock later decreases, actual availability decreases accordingly even if an
older stored limit is higher. The limit must be reduced, or automatic mode enabled,
when next saving that menu item.

### Completed-order PDF invoices

Apply [`202611210001_order_invoices.sql`](../supabase/migrations/202611210001_order_invoices.sql)
to an existing database after the preceding migrations. Use `supabase/setup.sql`
only for a new database. No additional environment variables are required.

The completion trigger issues one immutable invoice snapshot per order, in the
same transaction as the status update. Historical completed orders are backfilled
with the migration's issue date. The PDF download uses this saved snapshot and
does not create another invoice. The customer endpoint keeps the existing visit
capability/authentication rules; the workspace endpoint requires an active
membership in the order's company. Direct table reads and writes are denied.

### Dine-in counter payments

Apply [`202611240001_counter_payments.sql`](../supabase/migrations/202611240001_counter_payments.sql)
after the invoice migration. For a fresh database, use the generated
`supabase/setup.sql` bundle.

After serving a dine-in order, staff collect payment and select **Mark paid**
in **Active orders**. The database records when and by whom payment was
confirmed. Repeating the action preserves the original confirmation. Customers
see the combined unpaid amount for the table visit, and invoice downloads and
**Finish visit** become available once every served order in that visit is paid.
Previously completed orders keep their original invoice access.
