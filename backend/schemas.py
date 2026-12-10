"""Pydantic schemas for request/response validation."""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


def _money(v: Decimal) -> Decimal:
    # Normalize to 2 dp for consistent storage/transport.
    return v.quantize(Decimal("0.01"))


class ParticipantInput(BaseModel):
    nickname: str = Field(..., min_length=1, max_length=60)
    already_spent: Decimal = Field(..., ge=0)

    # For "absent" mode
    absent_days: Optional[int] = Field(default=None, ge=0)
    absent_meals: Optional[int] = Field(default=None, ge=0, le=2)

    # For "present" mode
    present_days: Optional[int] = Field(default=None, ge=0)
    present_meals: Optional[int] = Field(default=None, ge=0, le=2)

    @field_validator("nickname")
    @classmethod
    def clean_nickname(cls, v: str) -> str:
        name = v.strip()
        if not name:
            raise ValueError("Nickname is required")
        return name

    @field_validator("already_spent")
    @classmethod
    def money_2dp(cls, v: Decimal) -> Decimal:
        return _money(v)


class PeriodCreateRequest(BaseModel):
    start_date: date
    end_date: date
    mode: Literal["absent", "present"]
    kaku_total_expense: Decimal = Field(..., ge=0)
    participants: list[ParticipantInput] = Field(..., min_length=1)

    @field_validator("kaku_total_expense")
    @classmethod
    def money_2dp(cls, v: Decimal) -> Decimal:
        return _money(v)

    @model_validator(mode="after")
    def validate_dates(self) -> "PeriodCreateRequest":
        if self.end_date < self.start_date:
            raise ValueError("Ending date cannot be earlier than starting date")
        return self


class ParticipantOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    period_id: int
    nickname: str
    present_meal_units: int
    present_days: int
    present_meals: int
    present_display: str
    present_decimal: float
    already_spent: Decimal
    created_at: datetime


class PeriodOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    period_name: Optional[str] = None
    start_date: date
    end_date: date
    total_days: int
    kaku_total_expense: Decimal
    created_at: datetime
    participants: list[ParticipantOut] = []


class PeriodSummaryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    period_name: Optional[str] = None
    start_date: date
    end_date: date
    total_days: int
    kaku_total_expense: Decimal
    created_at: datetime
    participant_count: int
    calculated_count: int


class PeriodRenameRequest(BaseModel):
    period_name: str = Field(..., min_length=1, max_length=120)

    @field_validator("period_name")
    @classmethod
    def clean_name(cls, v: str) -> str:
        name = v.strip()
        if not name:
            raise ValueError("Period name cannot be empty")
        return name


class PeriodLookupResponse(BaseModel):
    exists: bool
    period: Optional[PeriodOut] = None


class PayableRecordOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    period_id: int
    participant_id: int
    nickname: str
    present_meal_units: int
    present_days: int
    present_meals: int
    present_display: str
    present_decimal: float
    already_spent: Decimal
    final_payable: Decimal
    calculated_at: datetime


class CalculateRequest(BaseModel):
    nickname: str = Field(..., min_length=1, max_length=60)

    @field_validator("nickname")
    @classmethod
    def clean_nickname(cls, v: str) -> str:
        name = v.strip()
        if not name:
            raise ValueError("Nickname is required")
        return name


class CalculateResponse(BaseModel):
    period_id: int
    participant_id: int
    nickname: str
    final_payable: Decimal
    total_days: int
    present_meal_units: int
    present_display: str
    present_decimal: float
    already_spent: Decimal
    kaku_total_expense: Decimal
    total_already_spent: Decimal
    total_expense: Decimal
    total_present_meal_units: int
    individual_share: Decimal
    calculated_at: datetime
    record: PayableRecordOut


class MessageResponse(BaseModel):
    message: str


# ---------- Egg Management ----------

class EggParticipantInput(BaseModel):
    nickname: str = Field(..., min_length=1, max_length=60)
    eggs_consumed: int = Field(..., ge=0)

    @field_validator("nickname")
    @classmethod
    def clean_nickname(cls, v: str) -> str:
        name = v.strip()
        if not name:
            raise ValueError("Nickname is required")
        return name


class EggPeriodSaveRequest(BaseModel):
    period_name: Optional[str] = Field(default=None, max_length=120)
    starting_date: date
    total_egg_price: Decimal = Field(..., ge=0)
    total_eggs: int = Field(..., gt=0)
    participants: list[EggParticipantInput] = Field(default_factory=list)

    @field_validator("period_name")
    @classmethod
    def clean_period_name(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        name = v.strip()
        return name or None

    @field_validator("total_egg_price")
    @classmethod
    def money_2dp(cls, v: Decimal) -> Decimal:
        return _money(v)


class EggParticipantOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    period_id: int
    nickname: str
    eggs_consumed: int
    payable_amount: Optional[Decimal] = None
    created_at: datetime
    updated_at: datetime


class EggPeriodOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    period_name: Optional[str] = None
    starting_date: date
    total_egg_price: Decimal
    total_eggs: int
    remaining_eggs: int
    price_per_egg: Decimal
    consumed_eggs: int
    created_at: datetime
    updated_at: datetime
    participants: list[EggParticipantOut] = []


class EggPeriodSummaryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    period_name: Optional[str] = None
    starting_date: date
    total_egg_price: Decimal
    total_eggs: int
    remaining_eggs: int
    created_at: datetime
    updated_at: datetime
    participant_count: int
    consumed_eggs: int


class EggRenameRequest(BaseModel):
    period_name: str = Field(..., min_length=1, max_length=120)

    @field_validator("period_name")
    @classmethod
    def clean_name(cls, v: str) -> str:
        name = v.strip()
        if not name:
            raise ValueError("History name cannot be empty")
        return name


class EggCalculateResponse(BaseModel):
    period_id: int
    total_egg_price: Decimal
    total_eggs: int
    price_per_egg: Decimal
    remaining_eggs: int
    consumed_eggs: int
    participants: list[EggParticipantOut]


# ---------- Notes (global shared) ----------

class SharedNoteCreateRequest(BaseModel):
    title: Optional[str] = Field(default=None, max_length=120)
    content: str = Field(default="")

    @field_validator("title")
    @classmethod
    def clean_title(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        name = v.strip()
        return name or None


class SharedNoteUpdateRequest(BaseModel):
    title: str = Field(..., min_length=1, max_length=120)
    content: str = Field(default="")

    @field_validator("title")
    @classmethod
    def clean_title(cls, v: str) -> str:
        name = v.strip()
        if not name:
            raise ValueError("Note title cannot be empty")
        return name


class SharedNoteOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    content: str
    created_at: datetime
    updated_at: datetime


# ---------- Global delete-protection password ----------

class GlobalPasswordStatusOut(BaseModel):
    configured: bool
    owner_name: Optional[str] = None


class GlobalPasswordSetupRequest(BaseModel):
    owner_name: str = Field(..., min_length=1, max_length=80)
    password: str = Field(..., min_length=1, max_length=6)
    confirm_password: str = Field(..., min_length=1, max_length=6)

    @field_validator("owner_name")
    @classmethod
    def clean_owner_name(cls, v: str) -> str:
        name = v.strip()
        if not name:
            raise ValueError("Name is required")
        return name


class GlobalPasswordChangeRequest(BaseModel):
    previous_password: str = Field(..., min_length=1, max_length=6)
    new_owner_name: str = Field(..., min_length=1, max_length=80)
    new_password: str = Field(..., min_length=1, max_length=6)
    confirm_new_password: str = Field(..., min_length=1, max_length=6)

    @field_validator("new_owner_name")
    @classmethod
    def clean_new_owner_name(cls, v: str) -> str:
        name = v.strip()
        if not name:
            raise ValueError("New name is required")
        return name


class PasswordVerifyRequest(BaseModel):
    password: str = Field(..., min_length=1, max_length=6)


class ViewPasswordRequest(BaseModel):
    owner_name: str = Field(..., min_length=1, max_length=80)

    @field_validator("owner_name")
    @classmethod
    def clean_owner_name(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("Name is required")
        return v


class ViewPasswordResponse(BaseModel):
    owner_name: str
    password: str


class DeleteHistoryRequest(BaseModel):
    password: Optional[str] = Field(default=None, max_length=6)
