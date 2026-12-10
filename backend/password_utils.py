from __future__ import annotations

import re

from fastapi import HTTPException
from sqlalchemy.orm import Session

from .models import GlobalPasswordSetting

PASSWORD_RE = re.compile(r"^[A-Za-z0-9]{1,6}$")


def normalize_password(password: str | None) -> str:
    return password or ""


def validate_password_format(password: str | None, field_name: str = "Password") -> str:
    pw = normalize_password(password)
    if not pw:
        raise HTTPException(status_code=400, detail=f"{field_name} is required.")
    if len(pw) > 6:
        raise HTTPException(status_code=400, detail=f"{field_name} must be at most 6 characters.")
    if not PASSWORD_RE.fullmatch(pw):
        raise HTTPException(
            status_code=400,
            detail=f"{field_name} can contain only English letters and numbers (no spaces or special characters).",
        )
    return pw


def verify_password(password: str, setting: GlobalPasswordSetting) -> bool:
    """Compare the entered password with the case-sensitive plain-text value."""
    pw = normalize_password(password)
    return bool(pw) and pw == setting.password_plain


def get_password_setting(db: Session) -> GlobalPasswordSetting | None:
    return db.get(GlobalPasswordSetting, 1)


def is_password_configured(db: Session) -> bool:
    setting = get_password_setting(db)
    return bool(setting and setting.password_plain.strip())


def require_password_if_configured(db: Session, password: str | None, *, action: str = "delete this history") -> None:
    setting = get_password_setting(db)
    if setting is None or not is_password_configured(db):
        return
    pw = normalize_password(password)
    if not pw:
        raise HTTPException(status_code=401, detail="Global password is required to delete history.")
    if not verify_password(pw, setting):
        raise HTTPException(status_code=403, detail="Incorrect password. Deletion was not allowed.")
