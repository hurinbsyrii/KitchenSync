# KitchenSync teammate setup guide

Follow this guide to install and run KitchenSync on a new development device. Run commands from the repository root (the folder containing `package.json`) unless stated otherwise.

The project contains a Next.js product homepage, a company registration preview, and a Python FastAPI health endpoint. The homepage has an interactive workflow using fictional sample data. The registration form validates entries locally without creating accounts or saving data. Database tables, authentication, company data isolation, forecasting, receipt processing, background jobs, and email are not implemented or connected yet. You can run the preview without cloud credentials.

## 1. Install prerequisites

You need internet access for cloning and downloading dependencies, and access to the GitHub repository. Ask the repository owner for collaborator access if cloning is denied.

| Tool    | Required version                                                        | Notes                                                                              |
| ------- | ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Git     | Installed and available in your terminal                                | Used to clone and update the repository.                                           |
| Node.js | 22.14.0 or newer within Node 22                                         | The project requires `>=22.14.0 <23`; use the version in `.nvmrc` for consistency. |
| npm     | 10.x                                                                    | The project declares npm 10.9.2.                                                   |
| Python  | 3.12.x                                                                  | The Windows script downloads a local runtime automatically.                        |
| uv      | Windows: installed by the setup script; macOS/Linux: install separately | Manages the Python environment and locked dependencies.                            |

Install Git and Node.js using your organization's approved installer or version manager, then reopen your terminal. Verify:

```sh
git --version
node --version
npm --version
```

On macOS/Linux, install uv using the instructions at <https://docs.astral.sh/uv/getting-started/installation/> and verify `uv --version`. You do not need a global Python package installation or Docker for the current scaffold.

## 2. Clone the project

```sh
git clone https://github.com/hurinbsyrii/KitchenSync.git
cd KitchenSync
```

If you already cloned the repository, open that folder instead. Before updating an existing checkout, commit or stash your work, then run `git pull --ff-only`.

## 3. Set up dependencies

### Windows (PowerShell, x64)

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/setup.ps1
```

This uses a process-scoped execution-policy override to run the repository's setup script. The script:

- Runs `npm ci` using `package-lock.json`.
- Downloads the pinned uv 0.13.4 Windows x64 archive and checks its SHA-256 checksum before extraction.
- Creates local tooling under `.tools/`, installs Python 3.12 as needed, and synchronizes `services/forecasting/uv.lock` into `services/forecasting/.venv/`.
- Copies the environment examples into `.env.local` and `services/forecasting/.env` only if those files do not already exist.

Wait for `Environment ready`. The script currently downloads an x64 Windows binary; it does not select a native ARM64 binary.

### macOS / Linux

With Node 22, npm 10, and uv available:

```sh
npm ci
test -f .env.local || cp .env.example .env.local
test -f services/forecasting/.env || cp services/forecasting/.env.example services/forecasting/.env
uv sync --project services/forecasting --python 3.12 --locked
```

uv creates the service virtual environment and can download Python 3.12 when needed. Environment file copying above preserves existing local settings.

## 4. Configure the environment

The copied defaults are sufficient for the current registration preview and health endpoint. Leave unused service credentials blank. When integrations are implemented, obtain the team's development credentials through a private channel and fill in the following files:

| File                        | Variables                                                          | Purpose                                                                     |
| --------------------------- | ------------------------------------------------------------------ | --------------------------------------------------------------------------- |
| `.env.local`                | `NEXT_PUBLIC_APP_URL`                                              | Local web URL; defaults to `http://localhost:3000`.                         |
| `.env.local`                | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase project URL and browser-safe publishable key.                      |
| `.env.local`                | `SUPABASE_SERVICE_ROLE_KEY`                                        | Server-only administrative key, if required by future server code.          |
| `.env.local`                | `GEMINI_API_KEY`, `GEMINI_MODEL`                                   | Future server-side Gemini integration.                                      |
| `.env.local`                | `FORECASTING_API_URL`, `FORECASTING_API_KEY`                       | Local Python URL (`http://127.0.0.1:8000`) and future shared API key.       |
| `.env.local`                | `INNGEST_EVENT_KEY`, `INNGEST_SIGNING_KEY`                         | Future background jobs.                                                     |
| `.env.local`                | `RESEND_API_KEY`, `RESEND_FROM_EMAIL`                              | Future email integration.                                                   |
| `services/forecasting/.env` | `CORS_ORIGINS`                                                     | JSON array of allowed web origins; defaults to `["http://localhost:3000"]`. |
| `services/forecasting/.env` | `FORECASTING_API_KEY`                                              | Placeholder for future endpoint authentication; currently unused.           |

Both real environment files are ignored by Git. Never commit credentials. Variables beginning with `NEXT_PUBLIC_` can be exposed to browsers; keep administrative and secret keys server-only. Restart the relevant development server after changing environment settings.

No database migration or cloud provisioning is needed to run the scaffold. `supabase/migrations/` is reserved for future reviewed schema migrations. Installing the SDKs does not create Supabase, Gemini, Inngest, or Resend resources.

## 5. Run both development servers

Keep two terminals open in the repository root.

**Terminal 1 — web app (all platforms):**

```sh
npm run dev
```

Open <http://localhost:3000> for the KitchenSync homepage. Use its registration links or open <http://localhost:3000/register> for the company registration page.

**Terminal 2 — Python service (Windows):**

```powershell
npm run dev:forecasting
```

**Terminal 2 — Python service (macOS/Linux):**

```sh
uv run --directory services/forecasting uvicorn kitchensync_forecasting.main:app --reload --port 8000
```

The npm forecasting shortcut uses `.tools/uv.exe` and is Windows-specific. There is no need to activate the Python virtual environment when using uv.

Open <http://127.0.0.1:8000/health>; the response should be `{"status":"ok"}`. Interactive API documentation is at <http://127.0.0.1:8000/docs>. The health route is intentionally excluded from the API schema, so it will not appear in that documentation.

Stop each server with **Ctrl+C** in its terminal. These development servers run locally on your teammate's device.

## 6. Verify the installation

From the repository root:

```sh
npm run check
npm run format:check
```

On Windows:

```powershell
.tools/uv.exe run --directory services/forecasting ruff check .
.tools/uv.exe run --directory services/forecasting ruff format --check .
```

On macOS/Linux:

```sh
uv run --directory services/forecasting ruff check .
uv run --directory services/forecasting ruff format --check .
```

`npm run check` runs ESLint and TypeScript checks. Test tools are installed, but there are no feature tests yet. To verify a production web build separately, run `npm run build`, then `npm run start` (stop the web development server first if it uses port 3000). The Python service still runs separately.

## 7. Update your environment after pulling changes

After saving your work and pulling the latest commits, synchronize dependencies again:

```sh
npm ci
```

Then run the appropriate Python command:

```powershell
# Windows
.tools/uv.exe sync --project services/forecasting --python 3.12 --locked
```

```sh
# macOS / Linux
uv sync --project services/forecasting --python 3.12 --locked
```

Compare updated `.env.example` files with your local environment files and add any new variables manually. The Windows setup script can also be rerun; it preserves existing environment files. Use the committed lockfiles for onboarding and avoid changing them just to install dependencies.

## Troubleshooting

| Problem                                   | What to do                                                                                                                                                                                                        |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `git`, `node`, or `npm` is not recognized | Reopen the terminal after installation and check that the tool is on `PATH`.                                                                                                                                      |
| npm reports an unsupported engine         | Check `node --version` and `npm --version`; use Node 22 and npm 10 as specified above.                                                                                                                            |
| PowerShell blocks `npm.ps1`               | Use `npm.cmd` in place of `npm` (for example, `npm.cmd run dev`). The Windows setup script already uses `npm.cmd ci`.                                                                                             |
| `.tools/uv.exe` is missing                | Run the Windows setup script from the repository root. On macOS/Linux, use the explicit `uv` command instead of `npm run dev:forecasting`.                                                                        |
| uv checksum verification fails            | Stop setup and check the download/network with the maintainer. Do not bypass the checksum check.                                                                                                                  |
| Clone or dependency download fails        | Check repository access, internet connectivity, and any required organization proxy settings. Retry the setup command after resolving access.                                                                     |
| Port 3000 or 8000 is occupied             | Stop the other process or choose a different port. For web, use `npm run dev -- --port 3001`; for Python, change `--port 8000` in the explicit uv command. Update local URL settings and `CORS_ORIGINS` to match. |
| Python reports invalid CORS settings      | Use valid JSON such as `CORS_ORIGINS=["http://localhost:3000"]` in the Python `.env` file, then restart the service.                                                                                              |
| Environment changes do not appear         | Confirm you edited the correct file and restart the affected server. Cloud integrations will only work once application code connects them.                                                                       |

## Project map

| Path                                                | Contents                                   |
| --------------------------------------------------- | ------------------------------------------ |
| `src/app/`                                          | Next.js pages, layouts, and global styles. |
| `src/lib/`                                          | Shared web utilities.                      |
| `src/components/ui/`                                | Reserved for future UI components.         |
| `services/forecasting/src/kitchensync_forecasting/` | FastAPI service source.                    |
| `scripts/setup.ps1`                                 | Repeatable Windows setup.                  |
| `supabase/migrations/`                              | Reserved for database migrations.          |

Commit project source and approved configuration changes. Keep `node_modules/`, `.next/`, `.tools/`, `.venv/`, and real environment files local; they are ignored and should be recreated on each device.
