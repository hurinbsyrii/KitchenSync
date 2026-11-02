# KitchenSync

Development environment for the KitchenSync F&B ordering and stock planning project.

For installation, environment configuration, run commands, and troubleshooting on a teammate's device, see the [teammate setup guide](SETUP.md).

The web app includes a café-styled product homepage at `/`, a company registration preview at `/register`, and a free local receipt scanner at `/inventory`. The homepage introduces the system, provides an interactive sample workflow, includes FAQs, and opens a shared sign-in form. The registration page includes responsive layouts, form validation, password controls, and sign-in and policy dialogs. Sign-in remains a preview and does not authenticate or send credentials. The FastAPI service provides a health endpoint. Registration submissions validate locally; they do not create accounts, create workspaces, or save data. The receipt scanner reads images and PDFs locally in the browser with free OCR; confirmed stock updates stay in page memory only. Database tables, authentication, company data isolation, scheduled jobs, and email sending have not been implemented or connected. No cloud services are provisioned or deployed by this setup.

## Free local receipt scanner

Open [Inventory](http://localhost:3000/inventory), or choose **Inventory** on the homepage. Upload a JPG/JPEG, PNG, or PDF up to 8 MB (PDFs: up to 5 pages), then select **Scan receipt for free**.

Scanning uses Tesseract.js OCR and Mozilla PDF.js on your device. There is no API key, cloud AI subscription, quota, or per-scan charge. Workers, WebAssembly, English language data, and PDF support files are served by KitchenSync itself; no CDN is contacted during scanning. Your receipt file and recognized text stay in the browser. The first scan loads the local engine and language files, so give it a moment.

Use Node.js 22.14.0 with npm 10:

```powershell
npm.cmd ci
npm.cmd run dev
```

Installation, development, and production builds automatically run `scripts/prepare-receipt-ocr.mjs` to copy the locked OCR/PDF assets into ignored `public/receipt-ocr/`. No separate Python service or environment configuration is required for scanning. On this workstation, a portable Node.js 22 runtime is also available under `.tools/node-v22.14.0-win-x64/`.

Review the suggested supplier, date, receipt number, currency, totals, ingredients, quantities, units, and prices. Missing or ambiguous fields stay blank. Item unit prices are not guessed from line totals. Distinct repeated receipt rows remain separate. Local parsing excludes recognized tax, subtotal, discount, and payment rows, but layouts vary: compare every suggestion to the preview. OCR works best with clear printed Latin text; it is not a general-purpose language model. Handwriting, skewed photos, unusual layouts, and non-Latin scripts need more manual correction.

Use **Recognized receipt text** to inspect and correct the text. **Rebuild suggestions from text** replaces the draft with suggestions based on your corrections. You can always add or remove ingredients directly. Cancel and retry a scan, replace the receipt, or enter everything manually. Password-protected PDFs require an unlocked copy.

Received dates start at today and should be checked. Enter all required ingredient fields, currency, and expiry dates. Quantities must be positive, prices nonnegative, purchase/received dates cannot be in the future, received dates cannot precede purchase, and expiry cannot precede receipt. Differences between calculated and receipt totals are flagged because tax, discounts, and fees can legitimately differ.

Select **Review update**, inspect the summary, then explicitly select **Confirm local update**. Stock and simulated transaction history update only in this page's memory. The same draft cannot be confirmed twice. **Refresh or navigate away and all drafts, stock, and history are lost.** No database, localStorage, or file persistence is used for receipt data.

Implementation:

- `src/components/inventory-page.tsx` and `src/app/inventory/`: preview, progress/cancellation, editable suggestions, raw text correction, confirmation, stock, and history.
- `src/lib/receipt-ocr.ts`: browser OCR, embedded PDF text extraction, and scanned PDF rendering/recognition, with bounded image dimensions and page count.
- `src/lib/receipt-text.ts`: conservative receipt pattern parsing. The parser returns only text and numbers found on the receipt, leaving unidentified values blank.
- `src/lib/receipt.ts` and `src/lib/inventory.ts`: shared contract, file checks, review validation, totals, and memory-only stock aggregation.
- `scripts/prepare-receipt-ocr.mjs`: reproducible local assets and license notices.
- `src/app/api/receipts/scan/route.ts`: the former cloud endpoint returns HTTP 410 and makes no AI calls. Existing Gemini environment values are unused.
- `tests/receipts.spec.ts` and `tests/fixtures/receipt.png`: parser, real local OCR, upload format, and inventory regression checks using synthetic receipts.

Run verification:

```powershell
npm.cmd run check
npm.cmd run test:receipts
npm.cmd run build
```

These checks require no API key or paid service. Test a clear photo and both text-based and scanned PDFs in a current browser, review the suggested fields, and verify that confirmation adds history only once and refresh clears it.

## Employee account preview

Open `/employees/new` for the company owner's employee account form. It includes full name, email, phone number, a temporary password with confirmation, an automatically assigned Employee role, and a live account preview. The responsive page validates locally and clears password fields after successful validation. It does not create accounts, save employee details, assign real permissions, or send emails. Authentication, owner authorization, and linking the employee to the owner's company still require backend implementation.

## Ingredient and supplier setup preview

Open `/ingredient/setup` directly or select **Ingredient & Supplier** beneath Team in the workspace sidebar. The page has separate Ingredients and Suppliers tabs, so only one management table is shown at a time. Each tab includes a count, search, pagination, and add, edit, and delete dialogs. Ingredients also have a stock status filter and a status badge: **Low Stock** when current stock is less than or equal to the minimum, and **In Stock** otherwise.

The ingredient form accepts an amount and measurement together (for example, `2 kg`), minimum and current stock levels, and a required supplier. Supplier forms collect contact and address details. Forms validate entries, delete actions require confirmation, and a supplier linked to an ingredient cannot be deleted until that ingredient is reassigned or removed.

This is a frontend preview. Add, edit, and delete actions update React state only; all records reset when the page is refreshed. No ingredient or supplier data is saved to a database, shared between users, or protected by authentication yet.

## Customer ordering preview

Open `/customer` for the separate customer interface. It uses a chocolate-brown top navigation and cream page styling without the owner/employee sidebar. Customers can search and filter the mock restaurant catalog, browse restaurant menus by category, add items to a cart, change quantities, and preview checkout for delivery, pickup, or dine-in. Dine-in asks for a table number and has no delivery fee. The cart and preview orders are kept in this browser's local storage so they survive navigation and refreshes. Prices, the 5% service charge, and any delivery fee are calculated from the mock menu data.

On first entering a customer route, visitors choose **Continue with Email** or **Continue as Guest** in a centered popup. The choice is remembered in this browser. The profile icon opens `/customer/account`: guests can enter an email, and email users can edit their name, email, phone, and delivery address or sign out. Saved delivery addresses appear at checkout. The email option shows a Google-style icon, but this is only a local frontend flow: email is not verified, Google sign-in is not connected, no sign-in link is sent, and no account is created. Checkout no longer asks visitors to choose again. New preview orders start as **Pending Confirmation** and clear the submitted cart. The Orders page includes a clearly marked example accepted order so the confirmed screen can be reviewed. No employee confirmation workflow, shared order database, server-side price validation, or real payment processing is connected yet. Online payment is shown as coming soon; preview payment is cash on delivery, pickup, or dine-in. Generated food and restaurant images used by the customer pages are in `public/images/customer/`.

Customer routes are in separate folders: `src/app/customer/restaurants/` (listing and menu), `cart/`, `checkout/`, `account/`, and `orders/` (list, status, placed, and confirmed). Their screen components are split by feature in `src/components/customer/`.

## Stack

| Area                                        | Technology                                                   |
| ------------------------------------------- | ------------------------------------------------------------ |
| Web application and API                     | Next.js App Router, React, TypeScript                        |
| Styling                                     | Tailwind CSS and shadcn/ui configuration                     |
| Database, authentication, realtime, storage | Supabase SDKs; PostgreSQL hosted on Supabase when configured |
| Receipt scanning                            | Tesseract.js and PDF.js; local browser processing            |
| Forecasting service                         | Python 3.12, FastAPI, pandas, scikit-learn                   |
| Analytics charts                            | Recharts                                                     |
| Background jobs and email                   | Inngest SDK, Resend SDK                                      |
| Quality tools                               | ESLint, TypeScript, Prettier, Playwright, Ruff, pytest       |

## Windows setup

Install Node.js 22.14.0 with npm 10 and Git. From this repository:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/setup.ps1
```

The script installs the locked npm dependencies, downloads a checksum-verified portable uv binary, installs a local Python 3.12 runtime, synchronizes the locked Python dependencies, and creates ignored environment files if missing. Local tooling and environments stay under `.tools/` and `services/forecasting/.venv/`.

Start the web application:

```powershell
npm run dev
```

Open <http://localhost:3000>. In another terminal, start the Python service:

```powershell
npm run dev:forecasting
```

Health check: <http://127.0.0.1:8000/health>. API documentation: <http://127.0.0.1:8000/docs>.

## macOS / Linux setup

With Node.js 22, npm 10, and uv installed:

```sh
npm ci
cp .env.example .env.local
cp services/forecasting/.env.example services/forecasting/.env
uv sync --project services/forecasting --python 3.12 --locked
npm run dev
```

In another terminal:

```sh
uv run --directory services/forecasting uvicorn kitchensync_forecasting.main:app --reload --port 8000
```

## Service credentials

The frontend preview pages and health endpoint run without cloud credentials. SDK dependencies are installed for later integration. Populate `.env.local` when connecting services:

| Service     | Configuration                                                                              |
| ----------- | ------------------------------------------------------------------------------------------ |
| Supabase    | Project URL, publishable key, and server-only administrative key if needed                 |
| Forecasting | Local service URL and, when implementing protected endpoints, a shared server-only API key |
| Inngest     | Event and signing keys when jobs are implemented                                           |
| Resend      | API key and a verified sender address                                                      |

Python settings belong in `services/forecasting/.env`. The future forecasting API key is a placeholder; only the public health endpoint exists now. CORS permits the local web origin. CORS is not authentication.

Real `.env` files are ignored. Only variables prefixed with `NEXT_PUBLIC_` are intended for the browser. Supabase company membership, row-level security, and server authorization must be implemented before business data is exposed. The service-role key bypasses RLS and must remain server-only.

`supabase/migrations/` is reserved for reviewed schema migrations. It intentionally contains no application schema yet. Connect Supabase, Vercel, and a Python host such as Render separately when implementation/deployment begins.

## Checks

```powershell
npm run check
npm run format:check
.tools/uv.exe run --directory services/forecasting ruff check .
.tools/uv.exe run --directory services/forecasting ruff format --check .
```

`npm run check` runs linting and type checking; it does not create a production build. GitHub Actions runs these checks and verifies that the Python service imports successfully. Receipt scanner regression tests run with `npm.cmd run test:receipts`.

## Project layout

| Path                                   | Purpose                                                   |
| -------------------------------------- | --------------------------------------------------------- |
| `src/app/`                             | Next.js App Router scaffold                               |
| `src/app/ingredient/setup/`            | Ingredient and supplier UI preview                        |
| `src/app/customer/`                    | Customer browsing and order preview routes                |
| `src/lib/`                             | Shared utilities                                          |
| `src/components/customer/`             | Mock catalog, local state, and separate screen components |
| `src/components/workspace-sidebar.tsx` | Shared Team and Ingredient & Supplier navigation          |
| `src/components/ui/`                   | Reserved for future shadcn/ui components                  |
| `services/forecasting/`                | Python service and locked dependencies                    |
| `supabase/migrations/`                 | Future database migrations                                |
| `scripts/setup.ps1`                    | Repeatable Windows environment setup                      |

The homepage is in `src/components/homepage.tsx`, with styling in `src/app/homepage.css`. Its order, stock, and expiry examples use fictional data held only in component state. The registration component is in `src/components/registration-page.tsx`; its styling is in `src/app/globals.css`. See `docs/registration-design.md` for registration behavior and the reused café image's provenance. To add a shadcn/ui component later, run `npx shadcn@latest add <component>`.
