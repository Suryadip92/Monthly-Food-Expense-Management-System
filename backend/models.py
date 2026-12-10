"""SQLAlchemy ORM models for FoodLedger."""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    String,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .database import Base


class Period(Base):
    __tablename__ = "periods"
    __table_args__ = (
        UniqueConstraint("start_date", "end_date", name="uq_period_dates"),
        CheckConstraint("end_date >= start_date", name="ck_period_date_order"),
        CheckConstraint("kaku_total_expense >= 0", name="ck_period_kaku_nonneg"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    period_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    start_date: Mapped[date] = mapped_column(Date, nullable=False)
    end_date: Mapped[date] = mapped_column(Date, nullable=False)
    # Store money as NUMERIC(12,2) for accuracy; calculations use Decimal.
    kaku_total_expense: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    participants: Mapped[list["Participant"]] = relationship(
        back_populates="period", cascade="all, delete-orphan", order_by="Participant.id"
    )
    payable_records: Mapped[list["PayableRecord"]] = relationship(
        back_populates="period", cascade="all, delete-orphan"
    )


class Participant(Base):
    __tablename__ = "participants"
    __table_args__ = (
        UniqueConstraint("period_id", "nickname", name="uq_participant_period_nickname"),
        CheckConstraint("present_meal_units >= 0", name="ck_participant_present_nonneg"),
        CheckConstraint("already_spent >= 0", name="ck_participant_spent_nonneg"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    period_id: Mapped[int] = mapped_column(
        ForeignKey("periods.id", ondelete="CASCADE"), nullable=False, index=True
    )
    nickname: Mapped[str] = mapped_column(String(60), nullable=False)
    # Integer meal units: 1 day = 3 units. This is the ONLY attendance storage.
    present_meal_units: Mapped[int] = mapped_column(Integer, nullable=False)
    already_spent: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    period: Mapped[Period] = relationship(back_populates="participants")
    payable_record: Mapped["PayableRecord | None"] = relationship(
        back_populates="participant", uselist=False
    )


class PayableRecord(Base):
    __tablename__ = "payable_records"
    __table_args__ = (
        UniqueConstraint("period_id", "participant_id", name="uq_payable_period_participant"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    period_id: Mapped[int] = mapped_column(
        ForeignKey("periods.id", ondelete="CASCADE"), nullable=False, index=True
    )
    participant_id: Mapped[int] = mapped_column(
        ForeignKey("participants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    # Can be negative (participant should receive money back).
    final_payable: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    calculated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )

    period: Mapped[Period] = relationship(back_populates="payable_records")
    participant: Mapped[Participant] = relationship(back_populates="payable_record")


class EggPeriod(Base):
    __tablename__ = "egg_periods"
    __table_args__ = (
        CheckConstraint("total_eggs > 0", name="ck_egg_period_total_positive"),
        CheckConstraint("total_egg_price >= 0", name="ck_egg_period_price_nonneg"),
        CheckConstraint("remaining_eggs >= 0", name="ck_egg_period_remaining_nonneg"),
        CheckConstraint("remaining_eggs <= total_eggs", name="ck_egg_period_remaining_le_total"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    period_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    starting_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    total_egg_price: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    total_eggs: Mapped[int] = mapped_column(Integer, nullable=False)
    remaining_eggs: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    participants: Mapped[list["EggParticipant"]] = relationship(
        "EggParticipant",
        back_populates="period",
        cascade="all, delete-orphan",
        order_by="EggParticipant.id",
    )


class EggParticipant(Base):
    __tablename__ = "egg_participants"
    __table_args__ = (
        UniqueConstraint("period_id", "nickname", name="uq_egg_participant_period_nickname"),
        CheckConstraint("eggs_consumed >= 0", name="ck_egg_participant_consumed_nonneg"),
        CheckConstraint("payable_amount >= 0", name="ck_egg_participant_payable_nonneg"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    period_id: Mapped[int] = mapped_column(
        ForeignKey("egg_periods.id", ondelete="CASCADE"), nullable=False, index=True
    )
    nickname: Mapped[str] = mapped_column(String(60), nullable=False)
    eggs_consumed: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    payable_amount: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    period: Mapped[EggPeriod] = relationship("EggPeriod", back_populates="participants")


class SharedNote(Base):
    __tablename__ = "shared_notes"
    __table_args__ = (
        CheckConstraint("char_length(trim(title)) > 0", name="ck_shared_notes_title_not_empty"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    title: Mapped[str] = mapped_column(String(120), nullable=False)
    content: Mapped[str] = mapped_column(String, nullable=False, default="")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

class GlobalPasswordSetting(Base):
    __tablename__ = "global_password_settings"
    __table_args__ = (
        CheckConstraint("id = 1", name="ck_global_password_singleton"),
        CheckConstraint("char_length(trim(owner_name)) > 0", name="ck_global_password_owner_not_empty"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, default=1)
    owner_name: Mapped[str] = mapped_column(String(80), nullable=False)
    password_plain: Mapped[str] = mapped_column("password_hash", String(255), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

