"""The day-before reminder: one message a day, never twice, and one person's
trouble never keeps anybody else from being told."""

from __future__ import annotations

from collections.abc import Sequence
import datetime as dt
from decimal import Decimal
import uuid

import pytest

from personal_finance.contexts.alerts.application.bill_reminders import (
    ReminderRun,
    RemindersIncompleteError,
    SendBillRemindersUseCase,
    reminder_created_at,
)
from personal_finance.contexts.alerts.application.inbox import InboxEntry, InboxKind
from personal_finance.contexts.alerts.application.messages import (
    BillReminder,
    UpcomingCharge,
)
from personal_finance.contexts.alerts.application.ports import (
    DestinationRefusedError,
    TransportUnavailableError,
)
from personal_finance.contexts.alerts.domain.entities import AlertChannel
from personal_finance.contexts.alerts.domain.value_objects import (
    AlertPreference,
    AlertType,
    ChannelId,
    ChannelKind,
    ChatId,
    SecretHash,
)
from personal_finance.shared.domain.value_objects import (
    Currency,
    Money,
    PosixTime,
    UserId,
)


USER = UserId.new()
OTHER = UserId.new()
TODAY = dt.date(2026, 12, 31)
TOMORROW = dt.date(2027, 1, 1)
NOW = PosixTime.from_epoch_seconds(1_790_000_000)

GYM = UpcomingCharge(
    name="Gimnasio",
    amount=Money(amount=Decimal(120000), currency=Currency.COP),
    approximate=False,
)


class NobodyErased:
    """`ErasedUsers` for a test in which every account is alive."""

    def add(self, user_id: UserId, *, now: PosixTime) -> None:
        raise NotImplementedError

    def includes(self, user_id: UserId) -> bool:
        del user_id

        return False


class Recipients:
    def __init__(self, *users: UserId) -> None:
        self._users = users

    def remember(self, *, user_id: UserId, now: PosixTime) -> None:
        raise NotImplementedError

    def forget(self, user_id: UserId) -> None:
        raise NotImplementedError

    def everyone(self) -> Sequence[UserId]:
        return self._users


class Charges:
    def __init__(self, answers: dict[UserId, list[UpcomingCharge]]) -> None:
        self._answers = answers
        self.broken: set[UserId] = set()
        self.asked: list[dt.date] = []

    def due_on(self, *, user_id: UserId, day: dt.date) -> Sequence[UpcomingCharge]:
        self.asked.append(day)
        if user_id in self.broken:
            raise ValueError("odd data")
        return self._answers.get(user_id, [])


class Channels:
    def __init__(self, *channels: AlertChannel) -> None:
        self._channels = channels

    def find(self, *, user_id: UserId, channel_id: ChannelId) -> AlertChannel | None:
        raise NotImplementedError

    def list_by_user(self, user_id: UserId) -> Sequence[AlertChannel]:
        return [channel for channel in self._channels if channel.user_id == user_id]

    def save(self, channel: AlertChannel) -> None:
        raise NotImplementedError

    def save_verified(self, channel: AlertChannel) -> None:
        raise NotImplementedError

    def delete(self, *, user_id: UserId, channel_id: ChannelId) -> ChatId | None:
        raise NotImplementedError


class Deliveries:
    def __init__(self) -> None:
        self._marks: set[tuple[UserId, uuid.UUID, ChannelId]] = set()

    def was_delivered(
        self, *, user_id: UserId, event_id: uuid.UUID, channel_id: ChannelId
    ) -> bool:
        return (user_id, event_id, channel_id) in self._marks

    def record_delivery(
        self,
        *,
        user_id: UserId,
        event_id: uuid.UUID,
        channel_id: ChannelId,
        now: PosixTime,
    ) -> None:
        self._marks.add((user_id, event_id, channel_id))


class Sender:
    def __init__(self) -> None:
        self.sent: list[tuple[str, BillReminder]] = []
        self.down: set[str] = set()
        self.refuse: set[str] = set()

    def send_bill_reminder(self, *, chat_id: ChatId, reminder: BillReminder) -> None:
        if chat_id.value in self.down:
            raise TransportUnavailableError("down")
        if chat_id.value in self.refuse:
            raise DestinationRefusedError("blocked")
        self.sent.append((chat_id.value, reminder))


class Inbox:
    def __init__(self) -> None:
        self.entries: dict[tuple[int, uuid.UUID], InboxEntry] = {}

    def record(self, entry: InboxEntry) -> None:
        key = (entry.created_at.as_epoch_seconds(), entry.entry_id)
        self.entries.setdefault(key, entry)

    def recent(self, *, user_id: UserId, limit: int) -> Sequence[InboxEntry]:
        raise NotImplementedError

    def dismiss(self, *, user_id: UserId, entry_id: uuid.UUID) -> bool:
        raise NotImplementedError

    def dismiss_all(self, *, user_id: UserId) -> int:
        raise NotImplementedError


def _channel(
    user_id: UserId = USER, chat: str = "1001", *, wanted: bool = True
) -> AlertChannel:
    channel = AlertChannel.pending(
        user_id=user_id,
        kind=ChannelKind.TELEGRAM,
        link_hash=SecretHash(value=f"hash-{chat}"),
        now=NOW,
    )
    channel.verify(chat_id=ChatId(value=chat), label=None, now=NOW)
    if not wanted:
        channel.update_preference(
            AlertPreference(alert_type=AlertType.BILL_REMINDER, enabled=False),
        )
    return channel


class Morning:
    """One deployment: running it again keeps what the first run remembered."""

    def __init__(
        self,
        *channels: AlertChannel,
        charges: dict[UserId, list[UpcomingCharge]] | None = None,
        users: tuple[UserId, ...] = (USER,),
    ) -> None:
        self.charges = Charges({USER: [GYM]} if charges is None else charges)
        self.sender = Sender()
        self.inbox = Inbox()
        self._use_case = SendBillRemindersUseCase(
            recipients=Recipients(*users),
            charges=self.charges,
            channels=Channels(*channels),
            deliveries=Deliveries(),
            sender=self.sender,
            inbox=self.inbox,
            erased=NobodyErased(),
        )

    def run(self) -> ReminderRun:
        return self._use_case.execute(today=TODAY)


def test_tomorrows_charges_reach_telegram_and_the_inbox() -> None:
    morning = Morning(_channel())

    run = morning.run()

    assert morning.charges.asked == [TOMORROW]
    assert morning.sender.sent == [
        ("1001", BillReminder(due_on=TOMORROW, charges=(GYM,))),
    ]
    [entry] = morning.inbox.entries.values()
    assert entry.kind is InboxKind.BILL_REMINDER
    assert entry.created_at == reminder_created_at(TOMORROW)
    assert run == ReminderRun(users=1, reminders=1, delivered=1)


def test_nothing_due_says_nothing_anywhere() -> None:
    morning = Morning(_channel(), charges={})

    assert morning.run() == ReminderRun(users=1)
    assert morning.sender.sent == []
    assert morning.inbox.entries == {}


def test_running_the_morning_twice_sends_nothing_twice() -> None:
    morning = Morning(_channel())

    morning.run()
    again = morning.run()

    assert again.delivered == 0
    assert len(morning.sender.sent) == 1
    assert len(morning.inbox.entries) == 1


def test_somebody_without_telegram_still_finds_it_in_the_app() -> None:
    morning = Morning()

    assert morning.run() == ReminderRun(users=1, reminders=1)
    assert len(morning.inbox.entries) == 1


def test_a_channel_that_turned_it_off_is_left_alone() -> None:
    morning = Morning(_channel(wanted=False))

    morning.run()

    assert morning.sender.sent == []
    assert len(morning.inbox.entries) == 1


def test_a_failed_read_tells_the_others_and_is_tried_again() -> None:
    """Tomorrow's run asks about another day: a miss not retried is final."""
    morning = Morning(
        _channel(OTHER, "2002"),
        _channel(USER, "1001"),
        charges={USER: [GYM], OTHER: [GYM]},
        users=(USER, OTHER),
    )
    morning.charges.broken.add(USER)

    with pytest.raises(RemindersIncompleteError):
        morning.run()

    assert [chat for chat, _ in morning.sender.sent] == ["2002"]

    morning.charges.broken.clear()
    morning.run()

    assert [chat for chat, _ in morning.sender.sent] == ["2002", "1001"]


def test_an_outage_tells_everybody_else_and_then_asks_to_run_again() -> None:
    morning = Morning(
        _channel(chat="1001"),
        _channel(chat="1002"),
        _channel(OTHER, "2002"),
        charges={USER: [GYM], OTHER: [GYM]},
        users=(USER, OTHER),
    )
    morning.sender.down.add("1001")

    with pytest.raises(RemindersIncompleteError):
        morning.run()

    assert [chat for chat, _ in morning.sender.sent] == ["1002", "2002"]

    morning.sender.down.clear()
    morning.run()

    assert [chat for chat, _ in morning.sender.sent] == ["1002", "2002", "1001"]


def test_a_blocked_chat_is_not_a_failure() -> None:
    morning = Morning(_channel())
    morning.sender.refuse.add("1001")

    assert morning.run() == ReminderRun(users=1, reminders=1)


def test_the_inbox_moment_is_the_morning_before() -> None:
    assert reminder_created_at(TOMORROW).to_datetime() == dt.datetime(
        2026, 12, 31, 13, tzinfo=dt.UTC
    )
