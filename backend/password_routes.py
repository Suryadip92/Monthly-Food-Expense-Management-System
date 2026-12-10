from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from .database import get_db
from .models import GlobalPasswordSetting
from .password_utils import get_password_setting, hash_password, normalize_password, validate_password_format, verify_password
from .schemas import (
    GlobalPasswordChangeRequest,
    GlobalPasswordSetupRequest,
    GlobalPasswordStatusOut,
    MessageResponse,
    PasswordVerifyRequest,
)
from fastapi import HTTPException

router = APIRouter(prefix="/api/global-password", tags=["global-password"])


@router.get("/status", response_model=GlobalPasswordStatusOut)
def get_global_password_status(db: Session = Depends(get_db)) -> GlobalPasswordStatusOut:
    setting = get_password_setting(db)
    if not setting:
        return GlobalPasswordStatusOut(configured=False, owner_name=None)
    return GlobalPasswordStatusOut(configured=True, owner_name=setting.owner_name)


@router.post("/setup", response_model=GlobalPasswordStatusOut)
def setup_global_password(payload: GlobalPasswordSetupRequest, db: Session = Depends(get_db)) -> GlobalPasswordStatusOut:
    existing = get_password_setting(db)
    if existing is not None:
        raise HTTPException(status_code=409, detail="Global password is already configured. Use change password flow.")

    owner_name = payload.owner_name.strip()
    if not owner_name:
        raise HTTPException(status_code=400, detail="Name is required.")

    password = validate_password_format(payload.password, "Password")
    confirm = normalize_password(payload.confirm_password)
    if password != confirm:
        raise HTTPException(status_code=400, detail="Password and confirm password do not match.")

    setting = GlobalPasswordSetting(id=1, owner_name=owner_name, password_hash=hash_password(password))
    db.add(setting)
    try:
        db.commit()
    except Exception:
        db.rollback()
        raise
    db.refresh(setting)
    return GlobalPasswordStatusOut(configured=True, owner_name=setting.owner_name)


@router.post("/change", response_model=GlobalPasswordStatusOut)
def change_global_password(payload: GlobalPasswordChangeRequest, db: Session = Depends(get_db)) -> GlobalPasswordStatusOut:
    setting = get_password_setting(db)
    if setting is None:
        raise HTTPException(status_code=404, detail="No global password is configured yet.")

    previous = normalize_password(payload.previous_password)
    if not previous:
        raise HTTPException(status_code=400, detail="Previous password is required.")
    if not verify_password(previous, setting.password_hash):
        # message requested by user is handled on frontend using owner_name; backend returns safe generic
        raise HTTPException(status_code=403, detail="Previous password is incorrect.")

    new_owner = payload.new_owner_name.strip()
    if not new_owner:
        raise HTTPException(status_code=400, detail="New name is required.")

    new_password = validate_password_format(payload.new_password, "New password")
    confirm = normalize_password(payload.confirm_new_password)
    if new_password != confirm:
        raise HTTPException(status_code=400, detail="New password and confirm password do not match.")

    setting.owner_name = new_owner
    setting.password_hash = hash_password(new_password)
    try:
        db.commit()
    except Exception:
        db.rollback()
        raise
    db.refresh(setting)
    return GlobalPasswordStatusOut(configured=True, owner_name=setting.owner_name)


@router.post("/verify", response_model=MessageResponse)
def verify_global_password(payload: PasswordVerifyRequest, db: Session = Depends(get_db)) -> MessageResponse:
    setting = get_password_setting(db)
    if setting is None:
        # No password configured means deletion allowed (per requirements)
        return MessageResponse(message="No global password configured.")
    pw = normalize_password(payload.password)
    if not pw:
        raise HTTPException(status_code=400, detail="Password is required.")
    if not verify_password(pw, setting.password_hash):
        raise HTTPException(status_code=403, detail="Incorrect password.")
    return MessageResponse(message="Password verified.")
