"""Telling somebody the day before a declared bill is charged.

The day before and not the same morning: the point is that there is still
time to move money into the account it comes out of. One message per day
however many bills fall on it — five separate ones is how alerts get
switched off.
"""

from __future__ import annotations

import dataclasses
import datetime as dt
import logging
from typing import TYPE_CHECKING
import uuid

from personal_finance.contexts.alerts.application.inbox import InboxEntry, InboxKind
from personal_finance.contexts.alerts.application.messages import BillReminder
from personal_finance.contexts.alerts.application.ports import (
    DestinationRefusedError,
    TransportUnavailableError,
)
from personal_finance.contexts.alerts.domain.value_objects import AlertType
from personal_finance.shared.domain.value_objects import PosixTime, UserId


if TYPE_CHECKING:
    from personal_finance.contexts.alerts.application.ports import (
        AlertChannelRepository,
        DeliveryLog,
        ErasedUsers,
        Inbox,
        Recipients,
        ReminderSender,
        UpcomingCharges,
    )


_logger = logging.getLogger(__name__)

# Fixed, so a day's id is the same on every run: running the job again finds
# the entry and the deliveries it already wrote.
REMINDER_NAMESPACE = uuid.UUID("c1b7a0de-52c4-4b0b-8a55-7a6f2f0d9e34")


def reminder_entry_id(user_id: UserId, due_on: dt.date) -> uuid.UUID:
    return uuid.uuid5(REMINDER_NAMESPACE, f"{user_id.value}:{due_on.isoformat()}")


def reminder_created_at(due_on: dt.date) -> PosixTime:
    """The day before, 13:00 UTC — eight in the morning in Bogotá.

    Fixed rather than "now", so a second run writes the same inbox key and
    the conditional write makes it a no-op.
    """
    return PosixTime.from_datetime(
        dt.datetime.combine(
            due_on - dt.timedelta(days=1),
            dt.time(13),
            tzinfo=dt.UTC,
        ),
    )


class RemindersIncompleteError(Exception):
    """Somebody could not be told; running the same morning again finishes it."""


@dataclasses.dataclass(frozen=True, slots=True, kw_only=True)
class ReminderRun:
    """What one morning did, for the log line and the tests."""

    users: int = 0
    reminders: int = 0
    delivered: int = 0
    failed: int = 0


class SendBillRemindersUseCase:
    """Every morning, tomorrow's charges, for everybody Alerts knows.

    One user failing never stops the others, and running a morning twice
    sends nothing twice: the entry id is derived from the user and the day,
    the inbox write is conditional on it, and each channel's delivery is
    remembered under it.
    """

    def __init__(
        self,
        *,
        recipients: Recipients,
        charges: UpcomingCharges,
        channels: AlertChannelRepository,
        deliveries: DeliveryLog,
        sender: ReminderSender,
        inbox: Inbox,
        erased: ErasedUsers,
    ) -> None:
        self._erased = erased
        self._recipients = recipients
        self._charges = charges
        self._channels = channels
        self._deliveries = deliveries
        self._sender = sender
        self._inbox = inbox

    def execute(self, *, today: dt.date) -> ReminderRun:
        """Raises `RemindersIncompleteError` at the end — never halfway — when
        anybody's failed, whatever the reason, so the scheduler runs it again;
        everybody already told is skipped by the delivery log.

        Whatever the reason, unlike Monday's summary: tomorrow's run asks
        about another day, so a table having a bad second would cost somebody
        the warning for good.
        """
        due_on = today + dt.timedelta(days=1)
        users = reminders = delivered = failed = 0

        for user_id in self._recipients.everyone():
            users += 1

            try:
                reminder = self._reminder(user_id, due_on)

                if reminder is None:
                    continue

                reminders += 1
                delivered += self._tell(user_id, reminder)
            except Exception:
                failed += 1
                # Without the error's text, which could carry somebody's bills.
                _logger.warning(
                    "bill reminder failed for one user",
                    extra={"user_id": str(user_id.value)},
                    exc_info=False,
                )

        run = ReminderRun(
            users=users,
            reminders=reminders,
            delivered=delivered,
            failed=failed,
        )
        _logger.info("bill reminders done", extra=dataclasses.asdict(run))

        if failed:
            raise RemindersIncompleteError(
                f"{failed} bill reminders could not be sent; run again",
            )

        return run

    def _reminder(self, user_id: UserId, due_on: dt.date) -> BillReminder | None:
        # Deleted while this run was walking the list it had already read.
        if self._erased.includes(user_id):
            return None

        charges = tuple(self._charges.due_on(user_id=user_id, day=due_on))

        return BillReminder(due_on=due_on, charges=charges) if charges else None

    def _tell(self, user_id: UserId, reminder: BillReminder) -> int:
        entry_id = reminder_entry_id(user_id, reminder.due_on)
        self._inbox.record(
            InboxEntry(
                user_id=user_id,
                entry_id=entry_id,
                created_at=reminder_created_at(reminder.due_on),
                kind=InboxKind.BILL_REMINDER,
                reminder=reminder,
            ),
        )

        sent = 0
        unavailable: TransportUnavailableError | None = None

        for channel in self._channels.list_by_user(user_id):
            if channel.chat_id is None or not channel.is_verified:
                continue

            if not channel.preferences.for_type(AlertType.BILL_REMINDER).enabled:
                continue

            if self._deliveries.was_delivered(
                user_id=user_id,
                event_id=entry_id,
                channel_id=channel.id,
            ):
                continue

            try:
                self._sender.send_bill_reminder(
                    chat_id=channel.chat_id,
                    reminder=reminder,
                )
            except DestinationRefusedError:
                continue
            except TransportUnavailableError as error:
                # The person's other channels still get told today.
                unavailable = error

                continue

            self._deliveries.record_delivery(
                user_id=user_id,
                event_id=entry_id,
                channel_id=channel.id,
                now=PosixTime.now(),
            )
            sent += 1

        if unavailable is not None:
            raise unavailable

        return sent
