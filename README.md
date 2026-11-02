# KitchenSync

Development environment for the KitchenSync F&B ordering and stock planning project.

For installation, environment configuration, run commands, and troubleshooting on a teammate's device, see the [teammate setup guide](SETUP.md).

The web app includes a café-styled product homepage at `/` and a company registration preview at `/register`. The homepage introduces the system, provides an interactive sample workflow, includes FAQs, and opens a shared sign-in form. The registration page includes responsive layouts, form validation, password controls, and sign-in and policy dialogs. Sign-in remains a preview and does not authenticate or send credentials. The FastAPI service provides a health endpoint. Registration submissions validate locally; they do not create accounts, create workspaces, or save data. Database tables, authentication, company data isolation, AI processing, scheduled jobs, and email sending have not been implemented or connected. No cloud services are provisioned or deployed by this setup.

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
| AI receipt extraction and recommendations   | Google GenAI SDK for Gemini                                  |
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
| Gemini      | Server-side API key and an available model identifier                                      |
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

`npm run check` runs linting and type checking; it does not create a production build. GitHub Actions runs these checks and verifies that the Python service imports successfully. Test tools are installed, but there are no feature tests yet.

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
