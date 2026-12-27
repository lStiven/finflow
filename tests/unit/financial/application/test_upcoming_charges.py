"""Which charges are worth telling somebody about the day before.

Only what still needs money in an account tomorrow: a charge already paid or
skipped, a paused bill, one on a closed account and money coming in all have
nothing to warn about.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
import datetime as dt
from decimal import Decimal

import pytest

from personal_finance.contexts.financial.application.bills import ListBillsUseCase
from personal_finance.contexts.financial.application.upcoming_charges import (
    ReadUpcomingChargesUseCase,
    UpcomingChargesQuery,
)
from personal_finance.contexts.financial.domain.bills import (
    BillCadence,
    BillId,
    ScheduledBill,
)
from personal_finance.contexts.financial.domain.entities import Account, Transaction
from personal_finance.contexts.financial.domain.value_objects import (
    AccountId,
    AccountKind,
    MovementDirection,
)
from personal_finance.shared.domain.value_objects import (
    Currency,
    Money,
    PosixTime,
    UserId,
)


USER = UserId.new()
OTHER = UserId.new()
TIMEZONE = "America/Bogota"
DUE = dt.datetime.now(dt.UTC).date() + dt.timedelta(days=3)


class Bills:
    def __init__(self, *bills: ScheduledBill) -> None:
        self._bills = bills

    def find(self, *, user_id: UserId, bill_id: BillId) -> ScheduledBill | None:
        raise NotImplementedError

    def list_by_user(self, user_id: UserId) -> list[ScheduledBill]:
        return [bill for bill in self._bills if bill.user_id == user_id]

    def store_link(
        self,
        bill: ScheduledBill,
        period: dt.date,
        *,
        dropped: frozenset[dt.date] = frozenset(),
    ) -> bool:
        raise NotImplementedError

    def save(self, bill: ScheduledBill) -> None:
        raise NotImplementedError

    def remove(self, *, user_id: UserId, bill_id: BillId) -> bool:
        raise NotImplementedError


class Accounts:
    def __init__(self, *accounts: Account) -> None:
        self._accounts = accounts

    def find(self, *, user_id: UserId, account_id: AccountId) -> Account | None:
        raise NotImplementedError

    def list_by_user(self, user_id: UserId) -> list[Account]:
        return [account for account in self._accounts if account.user_id == user_id]


class Charges:
    def __init__(self, *rows: Transaction) -> None:
        self._rows = {row.id.value: row for row in rows}

    def find_many(
        self, *, user_id: UserId, movement_ids: Sequence[str]
    ) -> Mapping[str, Transaction]:
        return {
            movement_id: self._rows[movement_id]
            for movement_id in movement_ids
            if movement_id in self._rows
        }


def _bill(
    name: str = "Gimnasio",
    *,
    user_id: UserId = USER,
    starts_on: dt.date = DUE,
    direction: MovementDirection = MovementDirection.OUTGOING,
    account_id: AccountId | None = None,
    variable: bool = False,
) -> ScheduledBill:
    return ScheduledBill.declare(
        user_id=user_id,
        name=name,
        amount=Money(amount=Decimal(120000), currency=Currency.COP),
        cadence=BillCadence.MONTHLY,
        starts_on=starts_on,
        direction=direction,
        account_id=account_id,
        variable_amount=variable,
    )


def _names(
    *bills: ScheduledBill,
    accounts: Accounts | None = None,
    charges: Charges | None = None,
) -> list[str]:
    use_case = ReadUpcomingChargesUseCase(
        bills=ListBillsUseCase(
            bills=Bills(*bills),
            accounts=accounts or Accounts(),
            charges=charges or Charges(),
        ),
    )

    return [
        charge.name
        for charge in use_case.execute(
            UpcomingChargesQuery(user_id=USER, due_on=DUE, timezone=TIMEZONE),
        )
    ]


def test_only_what_falls_on_that_very_day() -> None:
    assert _names(
        _bill("Luz", starts_on=DUE),
        _bill("Arriendo", starts_on=DUE),
        _bill("Agua", starts_on=DUE + dt.timedelta(days=1)),
    ) == ["Arriendo", "Luz"]


def test_somebody_elses_bill_is_never_told() -> None:
    assert _names(_bill(user_id=OTHER)) == []


def test_money_coming_in_is_not_a_charge() -> None:
    assert _names(_bill("Nómina", direction=MovementDirection.INCOMING)) == []


def test_a_skipped_charge_is_left_out() -> None:
    bill = _bill()
    bill.skip(DUE)

    assert _names(bill) == []


def test_a_paused_bill_is_left_out() -> None:
    bill = _bill()
    bill.pause()

    assert _names(bill) == []


def test_a_charge_paid_early_is_left_out() -> None:
    bill = _bill()
    paid = Transaction.confirm_scheduled(
        bill_id=bill.id.value,
        user_id=USER,
        period=DUE,
        amount=bill.amount,
        direction=bill.direction,
        counterparty=bill.name,
        occurred_at=PosixTime.now(),
    )

    assert paid.id == bill.charge_id(DUE)
    assert _names(bill, charges=Charges(paid)) == []


@pytest.mark.parametrize("closed", [True, False])
def test_a_bill_on_a_closed_account_is_left_out(*, closed: bool) -> None:
    account = Account.open(
        user_id=USER,
        name="Ahorros",
        kind=AccountKind.SAVINGS,
        currency=Currency.COP,
        opened_at=PosixTime.now(),
    )
    if closed:
        account.close(PosixTime.now())

    names = _names(_bill(account_id=account.id), accounts=Accounts(account))

    assert names == ([] if closed else ["Gimnasio"])
