"""Core calculation logic for FoodLedger.

All attendance math uses INTEGER meal units (1 day = 3 units) to avoid
floating-point drift. Display values like 26.33 / 26.66 are formatting only.

Money is handled with Decimal and quantized to paise (0.01 INR). Final
payables are reconciled so they sum exactly to Kaku's total expense.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from decimal import Decimal, ROUND_DOWN, ROUND_HALF_UP
from typing import Iterable

MEALS_PER_DAY = 3
MONEY_Q = Decimal("0.01")


class CalculationError(ValueError):
    """Raised when calculation inputs are invalid."""


def quantize_money(value: Decimal) -> Decimal:
    return value.quantize(MONEY_Q, rounding=ROUND_HALF_UP)


def total_days(start_date: date, end_date: date) -> int:
    if end_date < start_date:
        raise CalculationError("Ending date cannot be earlier than starting date")
    return (end_date - start_date).days + 1


def meal_units_to_parts(meal_units: int) -> tuple[int, int]:
    if meal_units < 0:
        raise CalculationError("Meal units cannot be negative")
    days = meal_units // MEALS_PER_DAY
    meals = meal_units % MEALS_PER_DAY
    return days, meals


def present_display(meal_units: int) -> str:
    days, meals = meal_units_to_parts(meal_units)
    if meals == 0:
        return str(days)
    # Display notation requested by spec (0.33 / 0.66) — formatting only.
    decimal_part = "33" if meals == 1 else "66"
    return f"{days}.{decimal_part}"


def present_decimal(meal_units: int) -> float:
    """A friendly numeric for tooltips/charts. Not used for calculations."""
    days, meals = meal_units_to_parts(meal_units)
    return days + (meals / MEALS_PER_DAY)


def compute_present_units_from_absent(
    *, start: date, end: date, absent_days: int, absent_meals: int
) -> int:
    days = total_days(start, end)
    if absent_days < 0:
        raise CalculationError("Absent days cannot be negative")
    if absent_meals not in (0, 1, 2):
        raise CalculationError("Absent meals must be 0, 1, or 2")
    if absent_days > days:
        raise CalculationError("Absent days cannot exceed the total number of days in the period")

    total_units = days * MEALS_PER_DAY
    absent_units = (absent_days * MEALS_PER_DAY) + absent_meals
    present_units = total_units - absent_units
    if present_units <= 0:
        raise CalculationError(
            "Present meal units must be greater than zero. Check absent days/meals."
        )
    if present_units > total_units:
        # Should not happen given checks above, but keep it defensive.
        raise CalculationError("Present meal units cannot exceed total meal units for the period")
    return present_units


def compute_present_units_from_present(
    *, start: date, end: date, present_days: int, present_meals: int
) -> int:
    days = total_days(start, end)
    if present_days < 0:
        raise CalculationError("Present days cannot be negative")
    if present_meals not in (0, 1, 2):
        raise CalculationError("Present meals must be 0, 1, or 2")

    present_units = (present_days * MEALS_PER_DAY) + present_meals
    total_units = days * MEALS_PER_DAY
    if present_units <= 0:
        raise CalculationError("Present meal units must be greater than zero")
    if present_units > total_units:
        raise CalculationError(
            "Present attendance cannot exceed the total period duration ("
            f"{days} days / {total_units} meal units)."
        )
    return present_units


@dataclass(frozen=True)
class ParticipantShareInput:
    participant_id: int
    nickname: str
    present_meal_units: int
    already_spent: Decimal


@dataclass(frozen=True)
class ParticipantShareResult:
    participant_id: int
    nickname: str
    present_meal_units: int
    already_spent: Decimal
    individual_share: Decimal
    final_payable: Decimal


@dataclass(frozen=True)
class PeriodCalculation:
    total_already_spent: Decimal
    kaku_total_expense: Decimal
    total_expense: Decimal
    total_present_meal_units: int
    results: list[ParticipantShareResult]


def calculate_period_payables(
    participants: Iterable[ParticipantShareInput],
    *,
    kaku_total_expense: Decimal,
) -> PeriodCalculation:
    """Calculate final payable for every participant.

    Rounding reconciliation strategy:
    - Compute each raw share in Decimal.
    - Floor each share to paise (ROUND_DOWN) to get a base amount.
    - Distribute the remaining paise (due to flooring) one-by-one to
      participants with the largest fractional remainders (ties broken by
      larger present units, then participant_id for determinism).

    This guarantees:
    - every final payable is rounded to 2 decimals
    - sum(final_payable) == kaku_total_expense exactly
    - no unexplained penny drift
    """
    items = list(participants)
    if not items:
        raise CalculationError("At least one participant is required")

    kaku = quantize_money(Decimal(kaku_total_expense))
    if kaku < 0:
        raise CalculationError("Kaku's total expense cannot be negative")

    total_present = sum(p.present_meal_units for p in items)
    if total_present <= 0:
        raise CalculationError("Total present meal units must be greater than zero")

    total_already = sum((Decimal(p.already_spent) for p in items), Decimal("0.00"))
    total_already = quantize_money(total_already)
    total_expense = quantize_money(kaku + total_already)

    # Raw shares (high precision Decimal) and floor-to-paise base.
    raw_shares: list[Decimal] = []
    base_shares: list[Decimal] = []
    remainders: list[Decimal] = []
    for p in items:
        if p.present_meal_units <= 0:
            raise CalculationError(
                f"Participant '{p.nickname}' has zero present meal units; cannot calculate share"
            )
        raw = (total_expense * Decimal(p.present_meal_units)) / Decimal(total_present)
        base = raw.quantize(MONEY_Q, rounding=ROUND_DOWN)
        raw_shares.append(raw)
        base_shares.append(base)
        remainders.append(raw - base)

    # Distribute leftover paise to make the sum of shares == total_expense exactly.
    sum_base = sum(base_shares, Decimal("0.00"))
    leftover_paise = int(((total_expense - sum_base) / MONEY_Q).to_integral_value())
    if leftover_paise < 0:
        # Shouldn't happen with ROUND_DOWN, but guard anyway.
        leftover_paise = 0

    order = list(range(len(items)))
    # Largest remainder first; tie-breakers for stable, fair distribution.
    order.sort(
        key=lambda i: (
            remainders[i],
            Decimal(items[i].present_meal_units),
            -items[i].participant_id,
        ),
        reverse=True,
    )
    bonus = [Decimal("0.00")] * len(items)
    for k in range(min(leftover_paise, len(order))):
        bonus[order[k]] = MONEY_Q

    results: list[ParticipantShareResult] = []
    for idx, p in enumerate(items):
        share = quantize_money(base_shares[idx] + bonus[idx])
        already = quantize_money(Decimal(p.already_spent))
        final_payable = quantize_money(share - already)
        results.append(
            ParticipantShareResult(
                participant_id=p.participant_id,
                nickname=p.nickname,
                present_meal_units=p.present_meal_units,
                already_spent=already,
                individual_share=share,
                final_payable=final_payable,
            )
        )

    # Safety check: totals must reconcile exactly to kaku.
    total_payable = sum((r.final_payable for r in results), Decimal("0.00"))
    if quantize_money(total_payable) != kaku:
        # As a last resort, adjust the participant with the largest absolute payable
        # by the tiny delta. This should never trigger with the algorithm above.
        delta = quantize_money(kaku - total_payable)
        if results:
            j = max(range(len(results)), key=lambda i: abs(results[i].final_payable))
            r = results[j]
            results[j] = ParticipantShareResult(
                participant_id=r.participant_id,
                nickname=r.nickname,
                present_meal_units=r.present_meal_units,
                already_spent=r.already_spent,
                individual_share=quantize_money(r.individual_share + delta),
                final_payable=quantize_money(r.final_payable + delta),
            )

    return PeriodCalculation(
        total_already_spent=total_already,
        kaku_total_expense=kaku,
        total_expense=total_expense,
        total_present_meal_units=total_present,
        results=results,
    )
