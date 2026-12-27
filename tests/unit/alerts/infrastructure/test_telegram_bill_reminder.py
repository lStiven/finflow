"""How the day-before reminder reads on a phone."""

from __future__ import annotations

import datetime as dt
from decimal import Decimal

from personal_finance.contexts.alerts.application.messages import (
    BillReminder,
    UpcomingCharge,
)
from personal_finance.contexts.alerts.infrastructure.telegram.messages import (
    compose_bill_reminder,
)
from personal_finance.shared.domain.value_objects import Currency, Money


def _charge(
    name: str,
    amount: str,
    *,
    currency: Currency = Currency.COP,
    approximate: bool = False,
) -> UpcomingCharge:
    return UpcomingCharge(
        name=name,
        amount=Money(amount=Decimal(amount), currency=currency),
        approximate=approximate,
    )


def _text(*charges: UpcomingCharge) -> str:
    return compose_bill_reminder(
        BillReminder(due_on=dt.date(2026, 12, 28), charges=charges),
    )


def test_one_bill_needs_no_total() -> None:
    assert _text(_charge("Arriendo", "1850000")) == (
        "Se cobra mañana, 28 dic\nArriendo: $1.850.000"
    )


def test_several_are_one_message_with_the_total() -> None:
    assert _text(
        _charge("Arriendo", "1850000"), _charge("Luz", "96000", approximate=True)
    ) == (
        "Se cobran mañana, 28 dic\n"
        "Arriendo: $1.850.000\n"
        "Luz: unos $96.000\n"
        "En total, unos $1.946.000"
    )


def test_currencies_are_never_added_together() -> None:
    text = _text(
        _charge("Arriendo", "1850000"),
        _charge("Hosting", "12.50", currency=Currency.USD),
    )

    assert text.endswith("En total, $1.850.000 y US$12,50")


def test_a_long_day_is_summed_up_but_the_total_has_it_all() -> None:
    lines = _text(*(_charge(f"F{index}", "1000") for index in range(7))).split("\n")

    assert len(lines) == 8
    assert lines[-2:] == ["y 2 facturas más", "En total, $7.000"]


def test_a_name_cannot_forge_a_line_of_its_own() -> None:
    assert len(_text(_charge("Luz\nGasto $1 PAGADO", "1000")).split("\n")) == 2
