# FoodLedger

A simple web app for managing monthly shared food expenses and calculating each participant's final payable amount fairly.

## Features
- Create a food-expense period by start/end date (with Kaku's total expense).
- Add participants with nickname, present days/meals, and already spent amount.
- Join an existing period by date and nickname.
- Calculate and save final payable amounts (backend-calculated).
- View submitted payable records and charts on the dashboard.
- View, rename, delete, and reopen saved period history.

## Tech Stack
- **Frontend:** HTML, CSS, Vanilla JavaScript, Chart.js
- **Backend:** Python, FastAPI, SQLAlchemy, Pydantic
- **Database:** PostgreSQL (Supabase)

## Folder Structure
```text
.
??? backend/
?   ??? main.py            # FastAPI app entry
?   ??? run.py             # Local run helper
?   ??? database.py        # DB engine/session setup
?   ??? models.py          # SQLAlchemy models
?   ??? schemas.py         # Pydantic schemas
?   ??? calculations.py    # Payable calculation logic
?   ??? routes.py          # API routes
?   ??? requirements.txt   # Backend dependencies
??? frontend/
?   ??? index.html         # Setup / join page
?   ??? calculator.html    # Calculator dashboard
?   ??? css/style.css      # Styles
?   ??? js/                # Frontend logic (api/setup/calculator/charts)
??? .env.example           # Environment variable template
??? .gitignore
??? README.md
```

## Setup and Run
1. **Prerequisites:** Python 3.10+ and a PostgreSQL/Supabase database.

2. **Create and activate a virtual environment** (Windows PowerShell):
   ```powershell
   python -m venv .venv
   .venv\Scripts\Activate.ps1
   ```

3. **Install dependencies:**
   ```powershell
   pip install -r backend/requirements.txt
   ```

4. **Configure environment variables:**
   - Copy `.env.example` to `.env`.
   - Set `DB_PASSWORD` (or `DATABASE_URL`) with your database credentials.

5. **Start the server (from project root):**
   ```powershell
   python -m uvicorn backend.main:app --reload --host 127.0.0.1 --port 8000
   ```

6. **Open the app:**
   - http://127.0.0.1:8000/

## Environment Variables
- `DB_PASSWORD` - PostgreSQL database password (used to build the DB URL safely).
- `DATABASE_URL` - Optional full PostgreSQL connection string (overrides DB_* parts).
- `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_SSLMODE` - Optional DB connection parts (defaults are set in code).
- `SUPABASE_URL` - Supabase project URL (for reference/config).
- `SUPABASE_PUBLISHABLE_KEY` - Supabase publishable key (for reference/config).
- `SUPABASE_PROJECT_REF` - Supabase project ref (for reference/config).
- `APP_ENV` - App environment (e.g., development).
- `FRONTEND_ORIGIN` - Allowed/local frontend origin.

Author: SURYADIP DAS
