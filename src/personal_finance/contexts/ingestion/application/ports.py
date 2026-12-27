from __future__ import annotations

from collections.abc import Mapping, Sequence
import dataclasses
import datetime
from typing import Protocol

from personal_finance.contexts.ingestion.application.messages import (
    ParseNotificationMessage,
)
from personal_finance.contexts.ingestion.domain.entities import (
    BankNotification,
    UserInbox,
)
from personal_finance.contexts.ingestion.domain.forwarding_confirmation import (
    ForwardingConfirmation,
)
from personal_finance.contexts.ingestion.domain.model_standing import ModelStanding
from personal_finance.contexts.ingestion.domain.transactions import (
    ExtractedTransaction,
)
from personal_finance.contexts.ingestion.domain.value_objects import (
    EmailAddress,
    EmailMessageId,
    IdempotencyKey,
    NotificationDeferredReason,
    NotificationId,
    ProcessingStatus,
)
from personal_finance.shared.domain.value_objects import PosixTime, UserId


class BankNotificationRepository(Protocol):
    """Persistence port for `BankNotification`.

    `add_if_new` must be an atomic conditional write keyed on the
    notification's idempotency key, so at-least-once SQS/webhook redelivery
    never processes the same email twice.
    """

    def add_if_new(self, notification: BankNotification) -> BankNotification | None:
        """Persist `notification` and return None. If its idempotency key is
        already taken, write nothing and return the stored record instead, so
        a retry can resume an intake that failed midway.
        """
        ...

    def get(self, idempotency_key: IdempotencyKey) -> BankNotification | None:
        """Load the stored notification, or None if it is gone."""
        ...

    def save(self, notification: BankNotification) -> None:
        """Overwrite the stored notification with its current state."""
        ...

    def save_queued(self, notification: BankNotification) -> bool:
        """Store `notification`, just queued, only over a record still RECEIVED.

        An atomic conditional write: the parser may already have taken the
        message and moved the record on, and that record must not be put back
        to QUEUED — nor have a dropped body restored. False when it had.
        """
        ...


@dataclasses.dataclass(frozen=True, slots=True, kw_only=True)
class NotificationSummary:
    """One notification as a screen shows it: who sent it, when, and where it
    got to.

    Carries no body on purpose. Nothing on a list needs the email itself, two
    of the states have already discarded theirs, and a read model that asks
    for one would force the raw text to be copied into a second place to
    answer a question that never involves it.
    """

    id: NotificationId
    message_id: EmailMessageId
    sender: EmailAddress
    subject: str
    status: ProcessingStatus
    # Only ever set alongside `PENDING_FALLBACK`, and the difference between
    # its two values is the difference between "nothing read it" and "it was
    # read and refused".
    deferred_reason: NotificationDeferredReason | None
    received_at: PosixTime


@dataclasses.dataclass(frozen=True, slots=True, kw_only=True)
class NotificationPageRequest:
    """One window of a user's mail: which user, how far in, how many."""

    user_id: UserId
    limit: int
    offset: int = 0
    status: ProcessingStatus | None = None


@dataclasses.dataclass(frozen=True, slots=True, kw_only=True)
class NotificationPage:
    """What the window holds, and whether anything is behind it.

    `has_more` rather than a total on purpose: a total is a statement about
    every notification the account ever received, and answering it on a list
    that polls is what made the window cost the same as the whole history.
    Somebody who wants the totals asks for the counts.
    """

    notifications: Sequence[NotificationSummary]
    has_more: bool


class NotificationHistoryReader(Protocol):
    """The whole of what one user ever received.

    Apart from the list below because it is a different question with a
    different cost: onboarding asks when mail first got through and which
    senders were turned away, and neither can be answered from a page. A
    screen that polls must not depend on this.
    """

    def list_by_user(self, user_id: UserId) -> Sequence[NotificationSummary]:
        """Every notification belonging to `user_id`, in no particular order."""
        ...


class NotificationReader(NotificationHistoryReader, Protocol):
    """Read side: what arrived for one user.

    Separate from `BankNotificationRepository` because it answers with
    summaries rather than aggregates. Nothing here writes, nothing here can
    reach another user's mail, and an implementation must not scan the whole
    table to answer any of it — the cost of listing one person's
    notifications must not grow with everybody else's.
    """

    def page_by_user(self, request: NotificationPageRequest) -> NotificationPage:
        """One window of `request.user_id`'s notifications, newest first.

        The window is the read: an implementation must not fetch the user's
        whole history and slice it, which is the difference between a page
        that costs a page and one that costs an account's entire past on
        every poll.
        """
        ...

    def count_by_status(self, user_id: UserId) -> Mapping[ProcessingStatus, int]:
        """How many notifications `user_id` has in each status, over their
        whole history. Statuses with none of them may be absent.

        The one answer here that cannot be windowed, and therefore the one a
        caller has to ask for.
        """
        ...


class UserInboxRepository(Protocol):
    """Resolves an inbound address to the user who owns it, along with the
    senders that user trusts.
    """

    def find_by_address(self, address: EmailAddress) -> UserInbox | None:
        """Return the inbox registered for `address`, or None if no user owns
        it.
        """
        ...

    def find_by_user(self, user_id: UserId) -> Sequence[UserInbox]:
        """Return every inbox `user_id` owns, empty when they have none.

        This is a secondary access path: the hot path resolves one address at
        a time, so an implementation must not scan the whole table to answer
        it.
        """
        ...

    def save(self, inbox: UserInbox) -> None:
        """Create the inbox, or update the address, owner and approved senders
        of the one already registered.

        Only those fields: the two milestones below are written by a different
        path, on a different schedule, and an implementation that replaced the
        whole record here would erase a confirmation that landed a moment
        earlier.
        """
        ...

    def mark_forwarding_confirmed(
        self,
        *,
        address: EmailAddress,
        confirmed_at: PosixTime,
    ) -> bool:
        """Record that Google confirmed a forwarding request for `address`.

        False when no inbox owns the address, having written nothing. Must
        keep the earliest timestamp and must not touch the approved senders:
        this runs in the ingest worker while its owner may be editing them
        from a browser.
        """
        ...

    def mark_first_accepted(
        self,
        *,
        address: EmailAddress,
        accepted_at: PosixTime,
    ) -> bool:
        """Record that an email got past this inbox's sender filter.

        Same contract as `mark_forwarding_confirmed`: first write wins, the
        rest of the record is left alone, and a missing inbox is False rather
        than an exception.
        """
        ...


@dataclasses.dataclass(frozen=True, slots=True, kw_only=True)
class InboundEmail:
    """One message read off the ingest mailbox, normalized.

    `recipient` is the exact `+alias` address it was delivered to — that is
    what `ReceiveBankNotificationUseCase` uses to attribute it to a user.
    """

    recipient: EmailAddress
    sender: EmailAddress
    message_id: EmailMessageId
    subject: str
    raw_content: str
    received_at: PosixTime


class IngestMailboxReader(Protocol):
    """Reads new mail out of the one mailbox this deployment owns.

    Unlike a user's personal mailbox, this one exists for exactly this
    purpose, so there is no per-user permission to model here: one
    implementation, one account. It marks each message handled once `ack` is
    called for it, and deletes only what belongs to nobody, through `discard`.
    """

    def fetch_new(self) -> Sequence[InboundEmail]:
        """Every message not yet acknowledged."""
        ...

    def ack(self, emails: Sequence[InboundEmail]) -> None:
        """Mark these messages handled, so they are not fetched again.

        Takes a batch rather than one message at a time so an implementation
        can settle the whole poll in one round trip instead of one per
        message. Called only for messages already durably recorded —
        acknowledging first and recording second would let a crash in
        between lose one for good.
        """
        ...

    def discard(self, emails: Sequence[InboundEmail]) -> None:
        """Move these messages to the trash, where Gmail keeps them 30 days."""
        ...


class UserMail(Protocol):
    """One person's mail inside the accounts this deployment owns."""

    def erase(
        self,
        user_id: UserId,
        *,
        contact: EmailAddress | None,
        deadline: PosixTime,
    ) -> bool:
        """Move to the trash what reached their forwarding address and, when
        `contact` is known, what was sent to that address.

        Whether nothing is left. Safe to repeat.
        """
        ...


@dataclasses.dataclass(frozen=True, slots=True, kw_only=True)
class FallbackReading:
    """What one read by the model came back with.

    `transaction` is None whenever nothing usable came out. `not_bank_mail`
    is the model's own judgement that the email did not come from a bank —
    the only thing the abuse rule counts. It is False whenever a movement came
    out of the email, and whenever the answer could not be trusted at all: a
    failure of ours never strikes anybody.
    """

    transaction: ExtractedTransaction | None
    not_bank_mail: bool = False


class TransactionExtractor(Protocol):
    """Plan B: reads an alert no deterministic template understood.

    Only ever consulted after every template has missed, which is what keeps
    the cheap, repeatable, auditable path in charge of the common case. An
    implementation returns None when it cannot read the message — that is a
    normal answer, and far better than a plausible invention, because nothing
    downstream can tell a guessed amount from a real one.

    Whatever produces the result is untrusted: the returned value object is
    the contract, not the text some model wrote.
    """

    def extract(
        self,
        *,
        sender: EmailAddress,
        subject: str,
        body: str,
        received_at: PosixTime,
    ) -> FallbackReading:
        """Return what the alert says, or None if it cannot be read.

        `received_at` is context, not data: an alert that writes a date with
        no year is resolved against when it arrived.

        Raises `LLMTemporarilyUnavailableError` when the model is rate limited
        or down, so the caller can leave the email for another attempt instead
        of recording a failure that was never the email's fault.
        """
        ...


class ModelUsageQuota(Protocol):
    """How many emails one person may have the model read in a day.

    A cost limit, not a penalty: an email past it is kept unread rather than
    held against anybody. Templates never touch it — they cost nothing.
    """

    def reserve(
        self,
        *,
        user_id: UserId,
        notification_id: NotificationId,
        day: datetime.date,
    ) -> bool:
        """Take one of the day's reads for this notification, or refuse.

        Idempotent per notification: SQS delivers at least once, and a model
        that was down sends the same email round again, which must not spend
        a second read. Answers True for a notification that already holds
        one.
        """
        ...

    def release(
        self,
        *,
        user_id: UserId,
        notification_id: NotificationId,
        day: datetime.date,
    ) -> None:
        """Hand back a read the model never delivered — it was down, or
        refused the request — so an outage does not spend the day's reads on
        emails nobody read.
        """
        ...


class ModelStandingRepository(Protocol):
    """Persistence port for `ModelStanding`, one record per person.

    `save` is an optimistic write: it succeeds only if the stored version is
    still the one `get` returned, and bumps it. Two parse workers reading one
    person's mail at once must not both turn the same burst into a strike.
    """

    def get(self, user_id: UserId) -> ModelStanding:
        """The stored record, or a clean one at version 0 when there is none."""
        ...

    def save(self, standing: ModelStanding) -> bool:
        """Write it, unless somebody else wrote first; False if they did."""
        ...


class QueuePublisher(Protocol):
    """Port for handing a notification to the asynchronous parsing queue.

    Delivery is at-least-once: the same message may be enqueued more than
    once when a retry replays a partially completed intake.
    """

    def enqueue(self, message: ParseNotificationMessage) -> None: ...


class ForwardingConfirmer(Protocol):
    """Completes a Gmail forwarding request by following its confirmation link.

    A port rather than a direct call because this is the one place ingestion
    reaches out over the network to something that is not AWS, and the thing
    it reaches is named by untrusted mail. Keeping it behind an interface is
    what lets the poll loop be tested without one.
    """

    def confirm(self, confirmation: ForwardingConfirmation) -> bool:
        """Follow the link. True when Google accepted it.

        Returns rather than raises on a refusal: a link that has expired or
        was already used is a normal outcome, not a failure of the poll.
        """
        ...


class UserData(Protocol):
    """Everything this context holds about one person."""

    def erase(self, user_id: UserId, *, deadline: PosixTime) -> bool:
        """Delete all of it. Whether nothing is left; False when the deadline
        came first."""
        ...
