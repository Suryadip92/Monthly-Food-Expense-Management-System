# FoodLedger

FoodLedger is a full-stack application for managing shared monthly food expenses and egg purchases. It provides a browser-based frontend, a FastAPI backend, and a Supabase PostgreSQL database.

## Features

### Food and expenses
- Create or join a dated food period.
- Manage participants, attendance, shared expenses, and individual spending.
- Calculate and save participant settlements on the backend.
- Review, rename, and delete saved periods and calculator history.
- View interactive bar and pie charts for settlement data.

### Egg management
- Track egg purchases, prices, participant consumption, and remaining eggs.
- Calculate participant amounts and manage a separate egg history.

### Global password
- Set or change the global password and view it using the exact, case-sensitive owner name.
- Passwords are case-sensitive and limited to six English letters or numbers.
- When configured, the password protects deletion of food/calculator and egg histories. Viewing or renaming history does not require it.
- The global password is stored as plain text in the database to support the View Password feature. Treat database access and credentials as sensitive.

### Shared notes
- Create, edit, rename, and automatically save notes shared across the application.
- Reopen saved notes and delete an individual note after confirmation.
- Note deletion does not require the global password.

## Technology

| Area | Technologies |
|---|---|
| Frontend | HTML, CSS, vanilla JavaScript, Chart.js |
| Backend | Python 3.10+, FastAPI, Uvicorn |
| Validation and database access | Pydantic 2, SQLAlchemy 2 |
| Database | Supabase PostgreSQL via Psycopg 3 |
| Configuration | `python-dotenv` and environment variables |

## Setup

1. Clone the repository and enter its folder:

   ```bash
   git clone https://github.com/Suryadip92/Monthly-Food-Expense-Management-System.git
   cd Monthly-Food-Expense-Management-System
   ```

2. Create and activate a virtual environment:

   ```powershell
   python -m venv .venv
   .venv\Scripts\Activate.ps1
   ```

   On macOS or Linux, activate it with `source .venv/bin/activate`.

3. Install backend dependencies:

   ```bash
   pip install -r backend/requirements.txt
   ```

4. Copy `.env.example` to `.env` and configure the database connection:

   ```powershell
   Copy-Item .env.example .env
   ```

   Set either `DB_PASSWORD` with the optional `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, and `DB_SSLMODE` values, or set a full `DATABASE_URL`. `DATABASE_URL` takes precedence. Use the connection details from your Supabase project.

   If a direct Supabase connection is unreachable on your network, use the Session Pooler URI from Supabase Dashboard > Connect. Copy its complete URI and URL-encode special characters in the password. Database connection attempts time out after 10 seconds.

5. Start the application from the repository root:

   ```bash
   python -m uvicorn backend.main:app --reload --host 127.0.0.1 --port 8000
   ```

## Local URLs

| URL | Description |
|---|---|
| `http://127.0.0.1:8000/` | FoodLedger home and food-period setup |
| `http://127.0.0.1:8000/calculator.html` | Food calculator and settlement dashboard |
| `http://127.0.0.1:8000/eggs` | Egg management |
| `http://127.0.0.1:8000/health` | Application and database health |
| `http://127.0.0.1:8000/docs` | Interactive API documentation |

## Data and configuration

The database contains separate tables for food periods and settlements, egg periods and participants, shared notes, and global password settings. The backend connects to PostgreSQL using the server-side environment configuration.

Keep real database credentials in `.env`, which is ignored by Git. `.env.example` contains safe sample values only. Never commit passwords, API keys, or other secrets.

## Project layout

```text
backend/      FastAPI application, database models, and API routes
frontend/     HTML pages, styles, and JavaScript
.env.example  Safe environment-variable template
```

## Author

SURYADIP DAS
