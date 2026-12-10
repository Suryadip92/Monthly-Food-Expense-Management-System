# FoodLedger

FoodLedger is a full-stack web application for managing shared meal expenses. It includes two separate modules in one app:

- **Food Management** for monthly food periods, attendance, payable calculation, charts, and history.
- **Egg Management** for egg purchase tracking, per-person egg consumption, remaining-egg tracking, payable calculation, and separate history.

The backend is built with FastAPI and SQLAlchemy, and data is stored in a PostgreSQL database (Supabase PostgreSQL).

## Key Features

### Food Management
- Create a food period with **start date**, **end date**, and **Kaku's total expense**.
- Add participants with nickname, present days/meals (or absent input mode), and already spent amount.
- Join an existing period by date range and nickname.
- Calculate and save final payable amounts on the backend (not trusted from frontend input).
- View submitted payable records and interactive **bar/pie charts** (Chart.js).
- Period history management: list, open, rename, and delete saved food periods.

### Egg Management
- Separate Egg Management page with a distinct UI theme.
- Enter **starting date**, **total egg price (?)**, and **total eggs purchased**.
- Live **remaining eggs** tracking.
- Add multiple participant cards with nickname + eggs consumed (+ / ? counters).
- Save egg history and calculate payable amounts on the backend.
- Separate egg history: list, open, rename, and delete egg records.
- Individual payable calculation based on actual eggs consumed.

### Global Shared Notes
- Globally shared Notes accessible from the FoodLedger home page (available to everyone using the app).
- Create unlimited notes.
- Automatic default naming for new notes (`Untitled 1`, `Untitled 2`, etc.).
- Edit note content and rename existing notes.
- Changes are automatically saved to the database (with save status feedback in the UI).
- Delete notes with a confirmation step.
- View previously created notes and reopen saved content.
- Notes persist after page reloads.
- Shared-note behavior: all users can view and modify the same notes (updates are visible after refresh/reopen).

## Technology Stack

| Layer | Technologies |
|---|---|
| Frontend | HTML, CSS, Vanilla JavaScript, Chart.js (CDN) |
| Backend | Python, FastAPI, Uvicorn |
| Data/Validation | SQLAlchemy 2.x, Pydantic 2.x |
| Database | PostgreSQL (Supabase PostgreSQL) via `psycopg` |
| Config | `python-dotenv` (`.env` file) |

## Project Structure

```text
.
??? backend/
?   ??? main.py            # FastAPI app entry, static page routes, startup/schema setup
?   ??? run.py             # Local run helper
?   ??? database.py        # SQLAlchemy engine/session and DB URL config
?   ??? models.py          # SQLAlchemy models (Food + Egg tables)
?   ??? schemas.py         # Pydantic request/response schemas
?   ??? calculations.py    # Food payable calculation logic (Decimal-based)
?   ??? routes.py          # Food Management + health API routes
?   ??? egg_routes.py      # Egg Management API routes
?   ??? requirements.txt   # Backend Python dependencies
??? frontend/
?   ??? index.html         # Home / Food setup-join page
?   ??? calculator.html    # Food calculator dashboard
?   ??? eggs.html          # Egg Management page
?   ??? css/
?   ?   ??? style.css      # Shared styles (Food + Egg themes/responsive)
?   ??? js/
?       ??? api.js         # Frontend API client wrapper
?       ??? setup.js       # Home/setup page logic
?       ??? calculator.js  # Food calculator/dashboard logic
?       ??? charts.js      # Chart.js rendering for food dashboard
?       ??? eggs.js        # Egg Management page logic
??? .env.example           # Environment variable template (no secrets)
??? .gitignore
??? README.md
```

## Installation & Setup

### 1. Clone the repository
```bash
git clone https://github.com/Suryadip92/Monthly-Food-Expense-Management-System.git
cd "Monthly-Food-Expense-Management-System"
```

### 2. Create and activate a Python virtual environment
**Windows (PowerShell):**
```powershell
python -m venv .venv
.venv\Scripts\Activate.ps1
```

**macOS/Linux:**
```bash
python3 -m venv .venv
source .venv/bin/activate
```

### 3. Install dependencies
```bash
pip install -r backend/requirements.txt
```

### 4. Configure environment variables
- Copy `.env.example` to `.env`.
- Set your database credentials (do **not** commit `.env`).

**Windows (PowerShell):**
```powershell
Copy-Item .env.example .env
```

**macOS/Linux:**
```bash
cp .env.example .env
```

Minimum required value for the default DB URL builder:
- `DB_PASSWORD` (your PostgreSQL/Supabase database password)

Optional:
- `DATABASE_URL` (full PostgreSQL connection string; overrides DB_* parts)

### 5. Connect the Supabase PostgreSQL database
The backend builds a PostgreSQL SQLAlchemy URL using `DB_*` values (or uses `DATABASE_URL` if provided).  
Update `.env` with your Supabase/Postgres connection details (host/user/port/db/sslmode/password). The password is URL-encoded by the app when building the connection URL.

> Keep database credentials private. Never commit real passwords, service-role keys, or secret tokens.

### 6. Start the FastAPI server
Run from the project root:
```bash
python -m uvicorn backend.main:app --reload --host 127.0.0.1 --port 8000
```

## Application URLs

| URL | Purpose |
|---|---|
| `http://127.0.0.1:8000/` | Home page (Food Management setup/join + food history modal) |
| `http://127.0.0.1:8000/eggs` | Egg Management page |
| `http://127.0.0.1:8000/calculator.html` | Food calculator dashboard (used by Food Management flow) |
| `http://127.0.0.1:8000/health` | Application + database health check |
| `http://127.0.0.1:8000/docs` | FastAPI Swagger API documentation |

> `/eggs.html` also redirects to `/eggs` for backward compatibility.

## Database

The app uses PostgreSQL tables managed through SQLAlchemy models.

### Food Management Tables
- `periods` ? Stores a food period (`start_date`, `end_date`, `kaku_total_expense`, optional `period_name`, timestamps).
- `participants` ? Stores participants for a food period (nickname, `present_meal_units`, `already_spent`).
- `payable_records` ? Stores calculated final payable per participant for a period.

**Relationships**
- One `period` has many `participants`.
- One `period` has many `payable_records`.
- One `participant` has one payable record (upserted on recalculation) for that period.
- Deleting a period cascades to related food participants/payable records.

### Egg Management Tables
- `egg_periods` ? Stores egg history records (`starting_date`, `total_egg_price`, `total_eggs`, `remaining_eggs`, optional `period_name`, timestamps).
- `egg_participants` ? Stores participant egg consumption for an egg period (`nickname`, `eggs_consumed`, `payable_amount`).

**Relationships**
- One `egg_period` has many `egg_participants`.
- Deleting an egg period cascades to related egg participants only.

### Notes Table
- `shared_notes` ? Stores globally shared notes (`title`, `content`, `created_at`, `updated_at`).

**Notes behavior (technical)**
- Notes are stored in the shared `shared_notes` table (not per-user/private notes).
- The Notes UI uses the backend Notes API; persistence is handled server-side through FastAPI + SQLAlchemy.

### RLS (Row Level Security) Note
- The project enables RLS on the Food, Egg, and Notes tables (`periods`, `participants`, `payable_records`, `egg_periods`, `egg_participants`, `shared_notes`).
- The current project does **not** define permissive RLS policies for end-user table access on these tables.
- `TRUNCATE`, `REFERENCES`, and `TRIGGER` privileges are revoked from `anon` and `authenticated` on `public.shared_notes` (6 revocations total). Existing table permissions/RLS configurations were preserved.
- The backend connects directly to PostgreSQL using the configured database credentials (SQLAlchemy/`psycopg`) as a server-side application connection. Because of this architecture, database access control is enforced by the backend/application logic rather than Supabase per-user RLS policies.

## API Documentation

FastAPI interactive docs are available at `/docs` (Swagger UI) and `/openapi.json`.

### Health
| Method | Endpoint | Description |
|---|---|---|
| GET | `/health` | App + DB health check (returns 200 when healthy, 503 when DB check fails) |
| GET | `/api/health` | Backward-compatible health endpoint (same response) |

### Food Management APIs (`/api`)
| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/periods` | Create a food period with participants |
| GET | `/api/periods/lookup` | Lookup period by start/end date |
| GET | `/api/periods` | List saved food periods (summary) |
| GET | `/api/periods/{period_id}` | Get a food period (with participants) |
| GET | `/api/periods/{period_id}/details` | Get period details for history/open |
| PATCH | `/api/periods/{period_id}` | Rename a food period |
| DELETE | `/api/periods/{period_id}` | Delete a food period and related records |
| GET | `/api/periods/{period_id}/participants` | List participants in a period |
| GET | `/api/periods/{period_id}/participants/by-nickname/{nickname}` | Get participant by nickname |
| POST | `/api/periods/{period_id}/calculate` | Calculate/save payable for a participant |
| GET | `/api/periods/{period_id}/payables` | List payable records for a period |
| GET | `/api/periods/{period_id}/history` | List calculation history (alias of payables) |

### Egg Management APIs (`/api/egg-periods`)
| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/egg-periods` | List egg histories |
| POST | `/api/egg-periods` | Create/save egg history |
| GET | `/api/egg-periods/{period_id}` | Get egg history details |
| PUT | `/api/egg-periods/{period_id}` | Update existing egg history |
| PATCH | `/api/egg-periods/{period_id}` | Rename egg history |
| DELETE | `/api/egg-periods/{period_id}` | Delete egg history |
| POST | `/api/egg-periods/{period_id}/calculate` | Calculate/store egg payable amounts |

### Notes APIs (`/api/notes`)
| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/notes` | List all shared notes |
| POST | `/api/notes` | Create a new shared note (auto-default title if omitted) |
| GET | `/api/notes/{note_id}` | Get a single shared note |
| PUT | `/api/notes/{note_id}` | Update a note title/content |
| DELETE | `/api/notes/{note_id}` | Delete a note |

## Security

- Store secrets in a local `.env` file (see `.env.example`).
- **Do not commit** `.env`, database passwords, API keys, service-role keys, or other credentials.
- `.gitignore` is configured to ignore `.env` files, virtual environments, caches, logs, and local files.
- The frontend calls the backend API; database credentials are used server-side only.

## Recent UI / UX Improvements (Implemented)
- Added a Notes modal/window on the home page for managing global shared notes.
- Added a delete-confirmation step before deleting a note (separate from the existing Food/Egg history delete flows).
- Improved Notes interaction responsiveness (faster note creation/opening flow in the UI) while keeping server-side persistence.

## Notes

- Food and Egg histories are separate features and separate tables.
- Notes are a separate global shared feature (separate `shared_notes` table and Notes API).
- Calculations are validated/computed on the backend.
- This project currently has no automated test suite in the repository; API behavior can be verified manually or via local scripts.

## Author

SURYADIP DAS
