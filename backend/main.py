"""FoodLedger FastAPI application entrypoint."""

from __future__ import annotations

import os
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

# Load .env from project root or backend folder (whichever is present).
ROOT = Path(__file__).resolve().parents[1]
load_dotenv(ROOT / ".env")
load_dotenv(Path(__file__).resolve().parent / ".env")

from .database import Base, engine  # noqa: E402
from .routes import router  # noqa: E402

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


def _ensure_schema_updates() -> None:
    """Lightweight, idempotent schema updates for existing databases.

    create_all() does not add new columns to existing tables, so we ensure
    the optional period_name column exists for History Management.
    """
    from sqlalchemy import text

    with engine.begin() as conn:
        conn.execute(
            text(
                "ALTER TABLE periods ADD COLUMN IF NOT EXISTS period_name VARCHAR(120)"
            )
        )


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

    @app.get("/calculator.html", include_in_schema=False)
    def serve_calculator() -> FileResponse:
        return FileResponse(FRONTEND_DIR / "calculator.html")
