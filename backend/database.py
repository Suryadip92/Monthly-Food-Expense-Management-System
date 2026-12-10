"""Database configuration and session management.

Supports two configuration styles:
- DATABASE_URL: full SQLAlchemy/Postgres URL (recommended for pooler URLs)
- DB_PASSWORD (+ optional DB_* parts): builds a safe URL with proper encoding

The password provided by the user contains special characters, so we must
URL-encode it when constructing a URL.
"""

from __future__ import annotations

import os
from contextlib import contextmanager
from typing import Generator
from urllib.parse import quote_plus

from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, sessionmaker, Session


def _build_database_url() -> str:
    # 1) Full URL wins (lets user switch to Supabase pooler easily).
    url = os.getenv("DATABASE_URL", "").strip()
    if url:
        # SQLAlchemy expects postgresql+psycopg for psycopg v3.
        if url.startswith("postgresql://"):
            url = url.replace("postgresql://", "postgresql+psycopg://", 1)
        return url

    password = os.getenv("DB_PASSWORD", "")
    if not password:
        raise RuntimeError(
            "Database configuration missing. Set DATABASE_URL or DB_PASSWORD in the environment/.env file."
        )

    # Direct Supabase connections can be IPv6-only; set DATABASE_URL to the
    # Session Pooler URI when the local network cannot reach IPv6.
    host = os.getenv("DB_HOST", "db.pqmgxwujkijhlhhvesln.supabase.co")
    port = os.getenv("DB_PORT", "5432")
    name = os.getenv("DB_NAME", "postgres")
    user = os.getenv("DB_USER", "postgres")
    sslmode = os.getenv("DB_SSLMODE", "require")

    user_enc = quote_plus(user)
    pwd_enc = quote_plus(password)  # critical: encodes # @ ? & / etc.
    return (
        f"postgresql+psycopg://{user_enc}:{pwd_enc}@{host}:{port}/{name}?sslmode={sslmode}"
    )


DATABASE_URL = _build_database_url()

# Pool settings are conservative for Supabase; pool_pre_ping avoids stale connections.
engine = create_engine(
    DATABASE_URL,
    connect_args={"connect_timeout": 10},
    pool_pre_ping=True,
    pool_size=5,
    max_overflow=5,
    future=True,
)

SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, future=True)


class Base(DeclarativeBase):
    pass


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


@contextmanager
def session_scope() -> Generator[Session, None, None]:
    """Context manager for scripts/one-off operations."""
    db = SessionLocal()
    try:
        yield db
        db.commit()
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()
