from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from .database import get_db
from .models import GlobalPasswordSetting
from .password_utils import (
    get_password_setting,
    normalize_password,
    validate_password_format,
    verify_password,
)
from .schemas import (
    GlobalPasswordChangeRequest,
    GlobalPasswordSetupRequest,
    GlobalPasswordStatusOut,
    MessageResponse,
    PasswordVerifyRequest,
    ViewPasswordRequest,
    ViewPasswordResponse,
)

router = APIRouter(prefix="/api/global-password", tags=["global-password"])


@router.get("/status", response_model=GlobalPasswordStatusOut)
def get_global_password_status(db: Session = Depends(get_db)) -> GlobalPasswordStatusOut:
    setting = get_password_setting(db)
    if not setting or not setting.password_plain.strip():
        return GlobalPasswordStatusOut(configured=False, owner_name=None)
    return GlobalPasswordStatusOut(configured=True, owner_name=setting.owner_name)


@router.post("/setup", response_model=GlobalPasswordStatusOut)
def setup_global_password(payload: GlobalPasswordSetupRequest, db: Session = Depends(get_db)) -> GlobalPasswordStatusOut:
    existing = get_password_setting(db)
    if existing is not None and existing.password_plain.strip():
        raise HTTPException(status_code=409, detail="Global password is already configured. Use change password flow.")

    owner_name = payload.owner_name.strip()
    if not owner_name:
        raise HTTPException(status_code=400, detail="Name is required.")

    password = validate_password_format(payload.password, "Password")
    confirm = normalize_password(payload.confirm_password)
    if password != confirm:
        raise HTTPException(status_code=400, detail="Password and confirm password do not match.")

    setting = existing or GlobalPasswordSetting(id=1)
    setting.owner_name = owner_name
    setting.password_plain = password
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
    if setting is None or not setting.password_plain.strip():
        raise HTTPException(status_code=404, detail="No global password is configured yet.")

    previous = normalize_password(payload.previous_password)
    if not previous:
        raise HTTPException(status_code=400, detail="Previous password is required.")
    if not verify_password(previous, setting):
        # Frontend uses owner_name from status to show the required message; keep backend detail safe.
        raise HTTPException(status_code=403, detail="Previous password is incorrect.")

    new_owner = payload.new_owner_name.strip()
    if not new_owner:
        raise HTTPException(status_code=400, detail="New name is required.")

    new_password = validate_password_format(payload.new_password, "New password")
    confirm = normalize_password(payload.confirm_new_password)
    if new_password != confirm:
        raise HTTPException(status_code=400, detail="New password and confirm password do not match.")

    setting.owner_name = new_owner
    setting.password_plain = new_password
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
    if setting is None or not setting.password_plain.strip():
        # No password configured means deletion allowed (per requirements)
        return MessageResponse(message="No global password configured.")
    pw = normalize_password(payload.password)
    if not pw:
        raise HTTPException(status_code=400, detail="Password is required.")
    if not verify_password(pw, setting):
        raise HTTPException(status_code=403, detail="Incorrect password.")
    return MessageResponse(message="Password verified.")


@router.post("/view", response_model=ViewPasswordResponse)
def view_global_password(payload: ViewPasswordRequest, db: Session = Depends(get_db)) -> ViewPasswordResponse:
    setting = get_password_setting(db)
    if setting is None or not setting.password_plain.strip():
        raise HTTPException(status_code=404, detail="No global password has been configured yet.")

    owner_input = payload.owner_name or ""
    if not owner_input:
        raise HTTPException(status_code=400, detail="Name is required.")

    # Case-sensitive exact match.
    if owner_input != (setting.owner_name or ""):
        raise HTTPException(status_code=403, detail="Name does not match the password owner.")

    stored_password = setting.password_plain
    if not stored_password:
        raise HTTPException(status_code=500, detail="Password could not be retrieved.")
    return ViewPasswordResponse(owner_name=setting.owner_name, password=stored_password)
