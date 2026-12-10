"""FastAPI routes for FoodLedger Egg Management."""

from __future__ import annotations

from decimal import Decimal, ROUND_HALF_UP

from fastapi import APIRouter, Body, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from .database import get_db
from .models import EggParticipant, EggPeriod
from .schemas import (
    DeleteHistoryRequest,
    EggCalculateResponse,
    EggParticipantOut,
    EggPeriodOut,
    EggPeriodSaveRequest,
    EggPeriodSummaryOut,
    EggRenameRequest,
    MessageResponse,
)
from .password_utils import require_password_if_configured

router = APIRouter(prefix="/api/egg-periods", tags=["egg-management"])


def _qmoney(v: Decimal) -> Decimal:
    return Decimal(v).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def _default_period_name(starting_date) -> str:
    return f"Eggs {starting_date.isoformat()}"


def _validate_and_prepare(period: EggPeriod | None, payload: EggPeriodSaveRequest):
    names: list[str] = []
    seen: set[str] = set()
    total_consumed = 0
    cleaned = []
    for item in payload.participants:
        nick = item.nickname.strip()
        if not nick:
            raise HTTPException(status_code=400, detail="Participant nickname cannot be empty")
        key = nick.lower()
        if key in seen:
            raise HTTPException(status_code=400, detail=f"Duplicate nickname '{nick}' in egg period")
        seen.add(key)
        names.append(nick)
        eggs = int(item.eggs_consumed)
        if eggs < 0:
            raise HTTPException(status_code=400, detail=f"Eggs consumed for '{nick}' cannot be negative")
        if eggs > payload.total_eggs:
            raise HTTPException(status_code=400, detail=f"Eggs consumed for '{nick}' cannot exceed total eggs purchased")
        total_consumed += eggs
        cleaned.append((nick, eggs))
    if total_consumed > payload.total_eggs:
        raise HTTPException(status_code=400, detail="Total eggs consumed cannot exceed total eggs purchased")
    remaining = payload.total_eggs - total_consumed
    period_name = (payload.period_name or "").strip() or (period.period_name if period else None) or _default_period_name(payload.starting_date)
    return period_name, remaining, cleaned


def _recalc_payables(period: EggPeriod) -> None:
    # Backend is source of truth; Decimal arithmetic only.
    total_eggs = Decimal(period.total_eggs)
    if total_eggs <= 0:
        raise HTTPException(status_code=400, detail="Total eggs purchased must be greater than zero")
    price_per_egg = Decimal(period.total_egg_price) / total_eggs
    for p in period.participants:
        p.payable_amount = _qmoney(price_per_egg * Decimal(int(p.eggs_consumed)))


def _period_to_out(period: EggPeriod) -> EggPeriodOut:
    consumed = sum(int(p.eggs_consumed) for p in period.participants)
    total_eggs = Decimal(period.total_eggs)
    price_per_egg = _qmoney((Decimal(period.total_egg_price) / total_eggs) if total_eggs > 0 else Decimal("0"))
    return EggPeriodOut(
        id=period.id,
        period_name=period.period_name,
        starting_date=period.starting_date,
        total_egg_price=_qmoney(Decimal(period.total_egg_price)),
        total_eggs=period.total_eggs,
        remaining_eggs=period.remaining_eggs,
        price_per_egg=price_per_egg,
        consumed_eggs=consumed,
        created_at=period.created_at,
        updated_at=period.updated_at,
        participants=[
            EggParticipantOut(
                id=p.id,
                period_id=p.period_id,
                nickname=p.nickname,
                eggs_consumed=int(p.eggs_consumed),
                payable_amount=_qmoney(Decimal(p.payable_amount)) if p.payable_amount is not None else None,
                created_at=p.created_at,
                updated_at=p.updated_at,
            )
            for p in period.participants
        ],
    )


def _get_period_or_404(db: Session, period_id: int) -> EggPeriod:
    stmt = select(EggPeriod).options(selectinload(EggPeriod.participants)).where(EggPeriod.id == period_id)
    period = db.execute(stmt).scalar_one_or_none()
    if period is None:
        raise HTTPException(status_code=404, detail="Egg history not found")
    return period


@router.get("", response_model=list[EggPeriodSummaryOut])
def list_egg_periods(db: Session = Depends(get_db)) -> list[EggPeriodSummaryOut]:
    stmt = select(EggPeriod).options(selectinload(EggPeriod.participants)).order_by(EggPeriod.starting_date.desc(), EggPeriod.id.desc())
    periods = db.execute(stmt).scalars().all()
    out: list[EggPeriodSummaryOut] = []
    for period in periods:
        consumed = sum(int(p.eggs_consumed) for p in period.participants)
        out.append(EggPeriodSummaryOut(
            id=period.id,
            period_name=period.period_name,
            starting_date=period.starting_date,
            total_egg_price=_qmoney(Decimal(period.total_egg_price)),
            total_eggs=period.total_eggs,
            remaining_eggs=period.remaining_eggs,
            created_at=period.created_at,
            updated_at=period.updated_at,
            participant_count=len(period.participants),
            consumed_eggs=consumed,
        ))
    return out


@router.post("", response_model=EggPeriodOut, status_code=201)
def create_egg_period(payload: EggPeriodSaveRequest, db: Session = Depends(get_db)) -> EggPeriodOut:
    period_name, remaining, cleaned = _validate_and_prepare(None, payload)
    period = EggPeriod(
        period_name=period_name,
        starting_date=payload.starting_date,
        total_egg_price=_qmoney(Decimal(payload.total_egg_price)),
        total_eggs=int(payload.total_eggs),
        remaining_eggs=remaining,
    )
    db.add(period)
    try:
        db.flush()
        for nick, eggs in cleaned:
            db.add(EggParticipant(period_id=period.id, nickname=nick, eggs_consumed=eggs, payable_amount=None))
        db.flush()
        # keep payable_amount null until calculate; but safe to leave null
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=400, detail="Could not save egg history. Please check names and values.")
    except Exception:
        db.rollback()
        raise
    db.refresh(period)
    period = _get_period_or_404(db, period.id)
    return _period_to_out(period)


@router.get("/{period_id}", response_model=EggPeriodOut)
def get_egg_period(period_id: int, db: Session = Depends(get_db)) -> EggPeriodOut:
    period = _get_period_or_404(db, period_id)
    return _period_to_out(period)


@router.put("/{period_id}", response_model=EggPeriodOut)
def update_egg_period(period_id: int, payload: EggPeriodSaveRequest, db: Session = Depends(get_db)) -> EggPeriodOut:
    period = _get_period_or_404(db, period_id)
    period_name, remaining, cleaned = _validate_and_prepare(period, payload)
    period.period_name = period_name
    period.starting_date = payload.starting_date
    period.total_egg_price = _qmoney(Decimal(payload.total_egg_price))
    period.total_eggs = int(payload.total_eggs)
    period.remaining_eggs = remaining

    # Replace participants for simplicity/correctness (same period only).
    for existing in list(period.participants):
        db.delete(existing)
    db.flush()
    for nick, eggs in cleaned:
        db.add(EggParticipant(period_id=period.id, nickname=nick, eggs_consumed=eggs, payable_amount=None))

    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=400, detail="Could not update egg history. Please check names and values.")
    except Exception:
        db.rollback()
        raise
    period = _get_period_or_404(db, period_id)
    return _period_to_out(period)


@router.patch("/{period_id}", response_model=EggPeriodSummaryOut)
def rename_egg_period(period_id: int, payload: EggRenameRequest, db: Session = Depends(get_db)) -> EggPeriodSummaryOut:
    period = _get_period_or_404(db, period_id)
    period.period_name = payload.period_name.strip()
    try:
        db.commit()
    except Exception:
        db.rollback()
        raise
    db.refresh(period)
    consumed = sum(int(p.eggs_consumed) for p in period.participants)
    return EggPeriodSummaryOut(
        id=period.id,
        period_name=period.period_name,
        starting_date=period.starting_date,
        total_egg_price=_qmoney(Decimal(period.total_egg_price)),
        total_eggs=period.total_eggs,
        remaining_eggs=period.remaining_eggs,
        created_at=period.created_at,
        updated_at=period.updated_at,
        participant_count=len(period.participants),
        consumed_eggs=consumed,
    )


@router.delete("/{period_id}", response_model=MessageResponse)
def delete_egg_period(
    period_id: int,
    payload: DeleteHistoryRequest | None = Body(default=None),
    db: Session = Depends(get_db),
) -> MessageResponse:
    require_password_if_configured(db, (payload.password if payload else None))
    period = _get_period_or_404(db, period_id)
    db.delete(period)
    db.commit()
    return MessageResponse(message="Egg history deleted")


@router.post("/{period_id}/calculate", response_model=EggCalculateResponse)
def calculate_egg_period(period_id: int, db: Session = Depends(get_db)) -> EggCalculateResponse:
    period = _get_period_or_404(db, period_id)
    # Revalidate stored values defensively
    if period.total_eggs <= 0:
        raise HTTPException(status_code=400, detail="Total eggs purchased must be greater than zero")
    consumed = sum(int(p.eggs_consumed) for p in period.participants)
    if consumed > period.total_eggs:
        raise HTTPException(status_code=400, detail="Consumed eggs exceed total eggs purchased")
    period.remaining_eggs = period.total_eggs - consumed
    _recalc_payables(period)
    try:
        db.commit()
    except Exception:
        db.rollback()
        raise
    period = _get_period_or_404(db, period_id)
    out = _period_to_out(period)
    return EggCalculateResponse(
        period_id=out.id,
        total_egg_price=out.total_egg_price,
        total_eggs=out.total_eggs,
        price_per_egg=out.price_per_egg,
        remaining_eggs=out.remaining_eggs,
        consumed_eggs=out.consumed_eggs,
        participants=out.participants,
    )
