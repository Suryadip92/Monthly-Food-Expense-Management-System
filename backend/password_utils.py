from __future__ import annotations

import re
import bcrypt
from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import GlobalPasswordSetting

PASSWORD_RE = re.compile(r"^[A-Za-z0-9]{1,6}$")


def normalize_password(password: str) -> str:
    return (password or "").strip()


def validate_password_format(password: str, field_name: str = "Password") -> str:
    pw = normalize_password(password)
    if not pw:
        raise HTTPException(status_code=400, detail=f"{field_name} is required.")
    if len(pw) > 6:
        raise HTTPException(status_code=400, detail=f"{field_name} must be at most 6 characters.")
    if not PASSWORD_RE.fullmatch(pw):
        raise HTTPException(status_code=400, detail=f"{field_name} can contain only English letters and numbers (no spaces or special characters).")
    return pw


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt(rounds=12)).decode("utf-8")


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode("utf-8"), password_hash.encode("utf-8"))
    except Exception:
        return False


def get_password_setting(db: Session) -> GlobalPasswordSetting | None:
    return db.get(GlobalPasswordSetting, 1)


def is_password_configured(db: Session) -> bool:
    return get_password_setting(db) is not None


def require_password_if_configured(db: Session, password: str | None, *, action: str = "delete this history") -> None:
    setting = get_password_setting(db)
    if setting is None:
        return
    pw = normalize_password(password or "")
    if not pw:
        raise HTTPException(status_code=401, detail="Global password is required to delete history.")
    if not verify_password(pw, setting.password_hash):
        raise HTTPException(status_code=403, detail="Incorrect password. Deletion was not allowed.")
