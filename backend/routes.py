"""FastAPI routes for FoodLedger."""

from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Optional

from fastapi import APIRouter, Body, Depends, HTTPException, Query
from fastapi.responses import JSONResponse
from sqlalchemy import func, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from .calculations import (
    CalculationError,
    ParticipantShareInput,
    calculate_period_payables,
    compute_present_units_from_absent,
    compute_present_units_from_present,
    present_decimal,
    present_display,
    total_days,
)
from .database import engine, get_db
from .models import Participant, PayableRecord, Period
from .schemas import (
    CalculateRequest,
    CalculateResponse,
    DeleteHistoryRequest,
    MessageResponse,
    ParticipantOut,
    PayableRecordOut,
    PeriodCreateRequest,
    PeriodLookupResponse,
    PeriodOut,
    PeriodRenameRequest,
    PeriodSummaryOut,
)
from .password_utils import require_password_if_configured

router = APIRouter(prefix="/api", tags=["foodledger"])


# ---------- helpers ----------

def _period_total_days(period: Period) -> int:
    return total_days(period.start_date, period.end_date)


def _participant_to_out(p: Participant) -> ParticipantOut:
    days, meals = divmod(p.present_meal_units, 3)
    return ParticipantOut(
        id=p.id,
        period_id=p.period_id,
        nickname=p.nickname,
        present_meal_units=p.present_meal_units,
        present_days=days,
        present_meals=meals,
        present_display=present_display(p.present_meal_units),
        present_decimal=present_decimal(p.present_meal_units),
        already_spent=Decimal(p.already_spent),
        created_at=p.created_at,
    )


def _default_period_name(start_date: date, end_date: date) -> str:
    return f"{start_date.strftime('%d %B %Y')} - {end_date.strftime('%d %B %Y')}"


def _period_name(period: Period) -> str:
    name = (period.period_name or "").strip()
    return name if name else _default_period_name(period.start_date, period.end_date)


def _period_to_out(period: Period, include_participants: bool = True) -> PeriodOut:
    participants = (
        [_participant_to_out(p) for p in sorted(period.participants, key=lambda x: x.id)]
        if include_participants
        else []
    )
    return PeriodOut(
        id=period.id,
        period_name=_period_name(period),
        start_date=period.start_date,
        end_date=period.end_date,
        total_days=_period_total_days(period),
        kaku_total_expense=Decimal(period.kaku_total_expense),
        created_at=period.created_at,
        participants=participants,
    )


def _record_to_out(record: PayableRecord) -> PayableRecordOut:
    p = record.participant
    days, meals = divmod(p.present_meal_units, 3)
    return PayableRecordOut(
        id=record.id,
        period_id=record.period_id,
        participant_id=record.participant_id,
        nickname=p.nickname,
        present_meal_units=p.present_meal_units,
        present_days=days,
        present_meals=meals,
        present_display=present_display(p.present_meal_units),
        present_decimal=present_decimal(p.present_meal_units),
        already_spent=Decimal(p.already_spent),
        final_payable=Decimal(record.final_payable),
        calculated_at=record.calculated_at,
    )


def _get_period_or_404(db: Session, period_id: int) -> Period:
    period = db.execute(
        select(Period).where(Period.id == period_id).options(joinedload(Period.participants))
    ).unique().scalar_one_or_none()
    if not period:
        raise HTTPException(status_code=404, detail="Period not found")
    return period


def _find_participant_in_period(period: Period, nickname: str) -> Optional[Participant]:
    nick = nickname.strip().lower()
    for p in period.participants:
        if p.nickname.strip().lower() == nick:
            return p
    return None


# ---------- endpoints ----------

def _health_payload(*, healthy: bool) -> dict:
    if healthy:
        return {
            "status": "healthy",
            "application": "FoodLedger",
            "database": "connected",
            "message": "Application is running successfully.",
        }
    return {
        "status": "unhealthy",
        "application": "FoodLedger",
        "database": "disconnected",
        "message": "Database connection failed.",
    }


def _check_database_connection() -> bool:
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        return True
    except Exception:
        return False


def health_response() -> JSONResponse:
    healthy = _check_database_connection()
    return JSONResponse(status_code=200 if healthy else 503, content=_health_payload(healthy=healthy))


@router.get("/health")
def health():
    """Backward-compatible API health endpoint (/api/health)."""
    return health_response()


@router.post("/periods", response_model=PeriodOut, status_code=201)
def create_period(payload: PeriodCreateRequest, db: Session = Depends(get_db)) -> PeriodOut:
    # Prevent duplicate period for same date range (friendly check before DB constraint).
    existing = db.execute(
        select(Period).where(
            Period.start_date == payload.start_date,
            Period.end_date == payload.end_date,
        )
    ).scalar_one_or_none()
    if existing:
        raise HTTPException(
            status_code=409,
            detail="A period for this date range already exists. Please load the existing period instead.",
        )

    # Validate unique nicknames (case-insensitive) within payload.
    seen: set[str] = set()
    for p in payload.participants:
        key = p.nickname.strip().lower()
        if key in seen:
            raise HTTPException(
                status_code=400,
                detail=f"Duplicate nickname '{p.nickname}' in the participant list. Nicknames must be unique within a period.",
            )
        seen.add(key)

    days = total_days(payload.start_date, payload.end_date)

    # Compute present meal units per participant based on selected mode.
    computed: list[tuple[str, int, Decimal]] = []
    for p in payload.participants:
        try:
            if payload.mode == "absent":
                if p.absent_days is None or p.absent_meals is None:
                    raise HTTPException(
                        status_code=400,
                        detail=f"Absent days and absent meals are required for '{p.nickname}'.",
                    )
                units = compute_present_units_from_absent(
                    start=payload.start_date,
                    end=payload.end_date,
                    absent_days=p.absent_days,
                    absent_meals=p.absent_meals,
                )
            else:
                if p.present_days is None or p.present_meals is None:
                    raise HTTPException(
                        status_code=400,
                        detail=f"Present days and present meals are required for '{p.nickname}'.",
                    )
                units = compute_present_units_from_present(
                    start=payload.start_date,
                    end=payload.end_date,
                    present_days=p.present_days,
                    present_meals=p.present_meals,
                )
        except CalculationError as e:
            raise HTTPException(status_code=400, detail=str(e)) from e

        computed.append((p.nickname.strip(), units, Decimal(p.already_spent)))

    total_present_units = sum(u for _, u, _ in computed)
    if total_present_units <= 0:
        raise HTTPException(status_code=400, detail="Total present meal units must be greater than zero.")

    period = Period(
        period_name=_default_period_name(payload.start_date, payload.end_date),
        start_date=payload.start_date,
        end_date=payload.end_date,
        kaku_total_expense=Decimal(payload.kaku_total_expense),
    )

    try:
        db.add(period)
        db.flush()  # get period.id

        for nickname, units, spent in computed:
            db.add(
                Participant(
                    period_id=period.id,
                    nickname=nickname,
                    present_meal_units=units,
                    already_spent=spent,
                )
            )

        db.commit()
    except IntegrityError as e:
        db.rollback()
        # Unique constraint on dates or nickname.
        msg = str(e.orig) if getattr(e, "orig", None) else str(e)
        if "uq_period_dates" in msg or "periods_start_date_end_date" in msg:
            raise HTTPException(
                status_code=409,
                detail="A period for this date range already exists. Please load the existing period instead.",
            ) from e
        if "uq_participant_period_nickname" in msg:
            raise HTTPException(
                status_code=400,
                detail="Duplicate nickname detected for this period.",
            ) from e
        raise HTTPException(status_code=400, detail="Database constraint error while saving the period.") from e
    except Exception:
        db.rollback()
        raise

    # Reload with participants for response.
    created = _get_period_or_404(db, period.id)
    return _period_to_out(created, include_participants=True)


@router.get("/periods/lookup", response_model=PeriodLookupResponse)
def lookup_period(
    start_date: date = Query(..., description="Period start date (YYYY-MM-DD)"),
    end_date: date = Query(..., description="Period end date (YYYY-MM-DD)"),
    db: Session = Depends(get_db),
) -> PeriodLookupResponse:
    if end_date < start_date:
        raise HTTPException(status_code=400, detail="Ending date cannot be earlier than starting date")

    period = db.execute(
        select(Period)
        .where(Period.start_date == start_date, Period.end_date == end_date)
        .options(joinedload(Period.participants))
    ).unique().scalar_one_or_none()

    if not period:
        return PeriodLookupResponse(exists=False, period=None)
    return PeriodLookupResponse(exists=True, period=_period_to_out(period, include_participants=True))


@router.get("/periods", response_model=list[PeriodSummaryOut])
def list_periods(db: Session = Depends(get_db)) -> list[PeriodSummaryOut]:
    # Aggregate participant and calculated-record counts per period.
    rows = db.execute(
        select(
            Period,
            func.count(func.distinct(Participant.id)).label("participant_count"),
            func.count(func.distinct(PayableRecord.id)).label("calculated_count"),
        )
        .outerjoin(Participant, Participant.period_id == Period.id)
        .outerjoin(PayableRecord, PayableRecord.period_id == Period.id)
        .group_by(Period.id)
        .order_by(Period.start_date.desc(), Period.end_date.desc(), Period.id.desc())
    ).all()

    result: list[PeriodSummaryOut] = []
    for period, participant_count, calculated_count in rows:
        result.append(
            PeriodSummaryOut(
                id=period.id,
                period_name=_period_name(period),
                start_date=period.start_date,
                end_date=period.end_date,
                total_days=_period_total_days(period),
                kaku_total_expense=Decimal(period.kaku_total_expense),
                created_at=period.created_at,
                participant_count=int(participant_count or 0),
                calculated_count=int(calculated_count or 0),
            )
        )
    return result


@router.get("/periods/{period_id}", response_model=PeriodOut)
def get_period(period_id: int, db: Session = Depends(get_db)) -> PeriodOut:
    period = _get_period_or_404(db, period_id)
    return _period_to_out(period, include_participants=True)


@router.get("/periods/{period_id}/details", response_model=PeriodOut)
def get_period_details(period_id: int, db: Session = Depends(get_db)) -> PeriodOut:
    """Full period details for loading an existing history item into the dashboard."""
    period = _get_period_or_404(db, period_id)
    return _period_to_out(period, include_participants=True)


@router.patch("/periods/{period_id}", response_model=PeriodOut)
def rename_period(period_id: int, payload: PeriodRenameRequest, db: Session = Depends(get_db)) -> PeriodOut:
    period = _get_period_or_404(db, period_id)
    period.period_name = payload.period_name.strip()
    try:
        db.commit()
        db.refresh(period)
    except Exception:
        db.rollback()
        raise
    # reload with participants
    period = _get_period_or_404(db, period_id)
    return _period_to_out(period, include_participants=True)


@router.delete("/periods/{period_id}", response_model=MessageResponse)
def delete_period(
    period_id: int,
    payload: DeleteHistoryRequest | None = Body(default=None),
    db: Session = Depends(get_db),
) -> MessageResponse:
    require_password_if_configured(db, (payload.password if payload else None))
    period = _get_period_or_404(db, period_id)
    try:
        # Explicitly remove associated records for clarity; FK cascades also protect integrity.
        db.query(PayableRecord).filter(PayableRecord.period_id == period.id).delete(synchronize_session=False)
        db.query(Participant).filter(Participant.period_id == period.id).delete(synchronize_session=False)
        db.delete(period)
        db.commit()
    except Exception:
        db.rollback()
        raise
    return MessageResponse(message="History deleted successfully.")


@router.get("/periods/{period_id}/participants", response_model=list[ParticipantOut])
def list_participants(period_id: int, db: Session = Depends(get_db)) -> list[ParticipantOut]:
    period = _get_period_or_404(db, period_id)
    return [_participant_to_out(p) for p in sorted(period.participants, key=lambda x: x.id)]


@router.get("/periods/{period_id}/participants/by-nickname/{nickname}", response_model=ParticipantOut)
def get_participant_by_nickname(period_id: int, nickname: str, db: Session = Depends(get_db)) -> ParticipantOut:
    period = _get_period_or_404(db, period_id)
    participant = _find_participant_in_period(period, nickname)
    if not participant:
        raise HTTPException(status_code=404, detail="Nickname not found in this period")
    return _participant_to_out(participant)


@router.post("/periods/{period_id}/calculate", response_model=CalculateResponse)
def calculate_payable(period_id: int, payload: CalculateRequest, db: Session = Depends(get_db)) -> CalculateResponse:
    period = _get_period_or_404(db, period_id)
    participant = _find_participant_in_period(period, payload.nickname)
    if not participant:
        raise HTTPException(status_code=404, detail="Nickname not found in this period. Please select an existing participant.")

    # Build calculation inputs from trusted DB values only.
    share_inputs = [
        ParticipantShareInput(
            participant_id=p.id,
            nickname=p.nickname,
            present_meal_units=p.present_meal_units,
            already_spent=Decimal(p.already_spent),
        )
        for p in sorted(period.participants, key=lambda x: x.id)
    ]

    try:
        calc = calculate_period_payables(share_inputs, kaku_total_expense=Decimal(period.kaku_total_expense))
    except CalculationError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e

    # Find this participant's result.
    result = next((r for r in calc.results if r.participant_id == participant.id), None)
    if result is None:
        raise HTTPException(status_code=500, detail="Calculation failed for the selected participant")

    # Upsert payable record (no duplicates for same participant+period).
    existing_record = db.execute(
        select(PayableRecord).where(
            PayableRecord.period_id == period.id,
            PayableRecord.participant_id == participant.id,
        )
    ).scalar_one_or_none()

    try:
        if existing_record:
            existing_record.final_payable = result.final_payable
            # calculated_at will auto-update via onupdate=func.now()
            record = existing_record
        else:
            record = PayableRecord(
                period_id=period.id,
                participant_id=participant.id,
                final_payable=result.final_payable,
            )
            db.add(record)
        db.commit()
        db.refresh(record)
        # Ensure participant relationship is available for response serialization.
        record.participant  # noqa: B018
    except IntegrityError as e:
        db.rollback()
        raise HTTPException(status_code=400, detail="Could not save the payable record.") from e
    except Exception:
        db.rollback()
        raise

    # Reload with participant relationship (refresh gives participant via lazy load; be explicit).
    record_out = _record_to_out(record)

    return CalculateResponse(
        period_id=period.id,
        participant_id=participant.id,
        nickname=participant.nickname,
        final_payable=result.final_payable,
        total_days=_period_total_days(period),
        present_meal_units=participant.present_meal_units,
        present_display=present_display(participant.present_meal_units),
        present_decimal=present_decimal(participant.present_meal_units),
        already_spent=Decimal(participant.already_spent),
        kaku_total_expense=calc.kaku_total_expense,
        total_already_spent=calc.total_already_spent,
        total_expense=calc.total_expense,
        total_present_meal_units=calc.total_present_meal_units,
        individual_share=result.individual_share,
        calculated_at=record.calculated_at,
        record=record_out,
    )


@router.get("/periods/{period_id}/payables", response_model=list[PayableRecordOut])
def list_payables(period_id: int, db: Session = Depends(get_db)) -> list[PayableRecordOut]:
    period = _get_period_or_404(db, period_id)
    records = db.execute(
        select(PayableRecord)
        .where(PayableRecord.period_id == period.id)
        .options(joinedload(PayableRecord.participant))
        .order_by(PayableRecord.calculated_at.desc(), PayableRecord.id.desc())
    ).unique().scalars().all()
    return [_record_to_out(r) for r in records]


@router.get("/periods/{period_id}/history", response_model=list[PayableRecordOut])
def period_history(period_id: int, db: Session = Depends(get_db)) -> list[PayableRecordOut]:
    # Same as payables: submitted calculation records for the period.
    return list_payables(period_id, db)
