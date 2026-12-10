"""FoodLedger FastAPI application entrypoint."""

from __future__ import annotations

import os
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles

# Load .env from project root or backend folder (whichever is present).
ROOT = Path(__file__).resolve().parents[1]
load_dotenv(ROOT / ".env")
load_dotenv(Path(__file__).resolve().parent / ".env")

from .database import Base, engine  # noqa: E402
from .routes import health_response, router  # noqa: E402
from .egg_routes import router as egg_router  # noqa: E402
from .notes_routes import router as notes_router  # noqa: E402
from .password_routes import router as password_router  # noqa: E402

app = FastAPI(
    title="FoodLedger API",
    version="1.0.0",
    description="Monthly food expense management and payable calculation API.",
)

# CORS: allow local frontend dev origins. When served by FastAPI static mount,
# same-origin requests won't need CORS, but this keeps local dev flexible.
frontend_origin = os.getenv("FRONTEND_ORIGIN", "http://localhost:8000")
allowed_origins = {
    frontend_origin,
    "http://localhost:8000",
    "http://127.0.0.1:8000",
    "http://localhost:5500",
    "http://127.0.0.1:5500",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
}
app.add_middleware(
    CORSMiddleware,
    allow_origins=sorted(o for o in allowed_origins if o),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(router)
app.include_router(egg_router)
app.include_router(notes_router)
app.include_router(password_router)


@app.api_route("/health", methods=["GET", "HEAD"], include_in_schema=False)
def health_check():
    """Application + database health check."""
    return health_response()


def _ensure_schema_updates() -> None:
    """Lightweight, idempotent schema updates for existing databases.

    create_all() does not add new columns to existing tables, so we ensure
    the optional period_name column exists for History Management.
    Also ensure Egg Management tables have RLS enabled (same security posture
    as existing tables: RLS on, no permissive policies, no FORCE RLS).
    """
    from sqlalchemy import text

    with engine.begin() as conn:
        conn.execute(
            text(
                "ALTER TABLE periods ADD COLUMN IF NOT EXISTS period_name VARCHAR(120)"
            )
        )
        # Egg tables may be created by create_all(); enforce RLS idempotently.
        conn.execute(text("ALTER TABLE IF EXISTS public.egg_periods ENABLE ROW LEVEL SECURITY"))
        conn.execute(text("ALTER TABLE IF EXISTS public.egg_participants ENABLE ROW LEVEL SECURITY"))
        # Ensure Notes table also has RLS enabled (same security posture as existing tables).
        conn.execute(text("ALTER TABLE IF EXISTS public.shared_notes ENABLE ROW LEVEL SECURITY"))
        # Global password settings table: RLS on, no permissive policies (same posture).
        conn.execute(text("ALTER TABLE IF EXISTS public.global_password_settings ENABLE ROW LEVEL SECURITY"))


@app.on_event("startup")
def on_startup() -> None:
    # Create tables if they do not exist (safe for this small app).
    # For production-grade migrations, use Alembic; kept simple here on purpose.
    Base.metadata.create_all(bind=engine)
    _ensure_schema_updates()


# Serve the frontend (single-app experience) when the frontend folder exists.
FRONTEND_DIR = ROOT / "frontend"
if FRONTEND_DIR.exists():
    app.mount("/css", StaticFiles(directory=FRONTEND_DIR / "css"), name="css")
    app.mount("/js", StaticFiles(directory=FRONTEND_DIR / "js"), name="js")

    @app.get("/", include_in_schema=False)
    def serve_index() -> FileResponse:
        return FileResponse(FRONTEND_DIR / "index.html")

    @app.get("/calculator", include_in_schema=False)
    @app.get("/calculator.html", include_in_schema=False)
    def serve_calculator() -> FileResponse:
        return FileResponse(FRONTEND_DIR / "calculator.html")

    @app.get("/eggs", include_in_schema=False)
    def serve_eggs() -> FileResponse:
        return FileResponse(FRONTEND_DIR / "eggs.html")

    @app.get("/eggs.html", include_in_schema=False)
    def serve_eggs_legacy() -> RedirectResponse:
        return RedirectResponse(url="/eggs", status_code=307)
