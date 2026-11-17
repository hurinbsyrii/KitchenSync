# KitchenSync backend setup

## Current status

The application code and SQL migrations implement the backend. Run `npm.cmd run check:supabase` to check the configured project. The customer interface uses published menus and the order backend. The deduction simulator uses sample data. Local PostgreSQL tests use a disposable PGlite database and do not modify Supabase.

## Finish the hosted setup

1. Open the KitchenSync project in Supabase and choose **SQL Editor → New query**.
2. Paste the entire contents of `supabase/setup.sql` and run it once. This generated file installs all migrations in one transaction. Use it for this new KitchenSync database; do not rerun it against an already installed schema. It does not drop or overwrite existing tables.
3. In **Authentication → URL Configuration**, set **Site URL** to `http://localhost:3000` and add `http://localhost:3000/auth/callback` to the allowed redirect URLs. The customer email flow also uses `http://localhost:3000/auth/callback?next=/customer`; allow that exact URL as well.
4. Keep email verification enabled. Configure your own SMTP provider in Supabase to deliver to employee/customer addresses outside your Supabase project team. Supabase's default test mail service restricts recipients to team addresses and has low sending limits. See [Supabase SMTP documentation](https://supabase.com/docs/guides/auth/auth-smtp).
5. Restart the app and run `npm.cmd run check:supabase`. It should report that the schema is available.

The configured variables are `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and `NEXT_PUBLIC_APP_URL`. The app uses the publishable key with the user's session. It does not require `SUPABASE_SERVICE_ROLE_KEY`. Never put an administrative key in a `NEXT_PUBLIC_` variable.

When deploying, replace `NEXT_PUBLIC_APP_URL` with the actual HTTPS origin and add the production callback URLs to Supabase. Invitation links use that origin. A localhost invitation is only usable on the machine running the app.

For an existing KitchenSync database, apply any pending migrations in filename order in the SQL Editor. If table ordering is already installed, apply `supabase/migrations/202611090001_receipt_matching.sql` before running the updated Inventory page. Set `NEXT_PUBLIC_APP_URL` to the deployed HTTPS origin before downloading QR codes for customers' phones.

## First complete workflow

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
2. In `/ingredient/setup`, add a supplier and an ingredient. All quantities use the ingredient's selected unit. Changing an existing ingredient's measurement is blocked; create a new ingredient instead.
3. At `/inventory`, scan a receipt locally or enter it manually. Check the supplier and choose an existing ingredient, create a new one, or skip each line. Fill in missing details such as expiry dates and confirm. The app adds stock to the chosen ingredients and remembers scanned names for that company's supplier. Receipt images and PDFs stay on the device.
4. In `/dashboard → Menu`, add a menu item, a price, and ingredient quantities per serving. Save it as available.
5. In `/dashboard → Settings`, enter the restaurant details and publish it.
6. In Dashboard > Tables, add a table and download its QR code. Scan it to open the restaurant menu with the table selected, then submit a dine-in order as a guest.
7. In `/dashboard → Orders`, staff can accept database orders. Acceptance deducts the saved recipe snapshot from unexpired stock, earliest expiry first; insufficient stock rolls the transaction back.
8. Refresh inventory to verify saved receipt and stock data.
9. Create an employee at `/employees/new` while signed in as the owner. The employee account is linked to the owner's company; share the temporary password privately. If email confirmation is enabled, sign-in requires confirmation first. Existing accounts can instead accept an invitation at `/employees/invite`. Deactivate/reactivate employees in Workspace → Team. A forced password change is not yet implemented.

## Implemented behavior

- Supabase email/password business accounts, email verification callback, session refresh, and authentication API endpoints. Customers can sign in with an email link or order as guests.
- Company membership and owner/employee permissions. Customers may order from multiple restaurants; they are not assigned to a restaurant's staff membership.
- Supplier and ingredient CRUD with company-scoped foreign keys. Historical stock/recipe references prevent destructive deletion of linked records.
- Transactional receipt confirmation, stock batches, movements, expiry-aware allocation, and waste records.
- Restaurant publishing, menu and recipe management, database-calculated prices and 5% service charge, guest/account order history, and staff acceptance/rejection.
- Receipt, order, and waste request IDs make retrying a submission safe. Recipe and price snapshots protect already-placed orders from later menu edits.
- A daily-average ingredient demand baseline from accepted orders over up to 28 calendar days, including days without orders. It is not a trained machine-learning forecast.

Customer visits use a random 256-bit capability sent in `X-KitchenSync-Visit`;
only its SHA-256 hash is saved with orders. These requests use an anonymous
Supabase client so an existing workspace login cannot expose previous customer
visits. Legacy clients still use the random HttpOnly guest cookie.
A scanned table link is validated against the published restaurant, and the
database supplies the table label on the order.

Each **Continue as Guest** action starts a new empty visit. Phone entry restores
an opaque capability and cart saved for that normalized number on the current
browser, without OTP or cross-device lookup. Clearing browser storage loses that
capability. Leaving a customer visit preserves phone profiles and does not sign
out staff. No database migration is required for customer visit separation.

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
- Connect the restored customer interface to the order backend when ready, then run the real two-company and customer/staff browser workflow against hosted Supabase.
- Configure hosting and production environment variables when ready to deploy.
- Online payments, automated expiry email delivery/scheduling, platform-admin tools, public reviews, receipt-file cloud storage, and a trained forecasting model are not implemented. The existing Python forecasting service still only exposes its health endpoint. These integrations require separate product/deployment configuration; the app does not claim they are active.
- Public launch also needs production terms/privacy information, backup policy, and request/abuse limits beyond the database's per-guest order throttle.

Reference: [Supabase Next.js authentication](https://supabase.com/docs/guides/auth/server-side/creating-a-client), [redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls), [SMTP](https://supabase.com/docs/guides/auth/auth-smtp).
