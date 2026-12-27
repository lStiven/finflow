"""What is about to be charged on one day — published for another context.

Alerts tells somebody the day before a declared bill is charged. Which
charges deserve that is Financial's answer: it owns the calendar, and it is
the only one that knows a charge was already paid, skipped, or belongs to a
bill whose account is closed.
"""

from __future__ import annotations

from collections.abc import Sequence
import dataclasses
import datetime as dt

from personal_finance.contexts.financial.application.bills import (
    ListBillsQuery,
    ListBillsUseCase,
)
from personal_finance.contexts.financial.domain.value_objects import MovementDirection
from personal_finance.shared.domain.value_objects import Money, UserId


@dataclasses.dataclass(frozen=True, slots=True, kw_only=True)
class UpcomingChargesQuery:
    user_id: UserId
    due_on: dt.date
    timezone: str


@dataclasses.dataclass(frozen=True, slots=True, kw_only=True)
class UpcomingChargeView:
    name: str
    amount: Money
    #: The bill varies every month, so `amount` is an average and not a price.
    approximate: bool


class ReadUpcomingChargesUseCase:
    def __init__(self, *, bills: ListBillsUseCase) -> None:
        self._bills = bills

    def execute(self, query: UpcomingChargesQuery) -> Sequence[UpcomingChargeView]:
        """The charges still expected on that day, by name.

        Only money going out. Settled charges are left out because nobody has
        anything left to do about them, and frozen bills because this app will
        not charge an account that is closed.
        """
        view = self._bills.execute(
            ListBillsQuery(
                user_id=query.user_id,
                since=query.due_on,
                until=query.due_on,
                timezone=query.timezone,
            ),
        )
        live = {
            summary.bill.id: summary.bill
            for summary in view.bills
            if not summary.frozen
        }

        return [
            UpcomingChargeView(
                name=live[charge.bill_id].name,
                amount=charge.amount,
                approximate=live[charge.bill_id].variable_amount,
            )
            for charge in view.occurrences
            if charge.bill_id in live
            and charge.direction is MovementDirection.OUTGOING
            and not charge.state.is_settled
        ]
