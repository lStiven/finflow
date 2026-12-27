"""Deleting an account: the request, and the work that follows it.

The request only closes the account and leaves a note. Everything else is
done later, in sweeps, because it cannot fit in a request: tables accept few
writes a second and the API is cut at thirty seconds.
"""

from __future__ import annotations

from collections.abc import Callable, Sequence
import dataclasses
import logging

from personal_finance.contexts.identity.application.commands import (
    DeleteAccountCommand,
)
from personal_finance.contexts.identity.application.contacts import (
    AccountContactDirectory,
)
from personal_finance.contexts.identity.application.ports import (
    AccountErasureRepository,
    AuthenticatedUser,
    ContextDataEraser,
    CredentialNotifier,
    CredentialRecords,
    PasswordHasher,
    UserRepository,
)
from personal_finance.contexts.identity.domain.entities import User
from personal_finance.contexts.identity.domain.erasure import (
    AccountErasure,
    ErasureStage,
)
from personal_finance.contexts.identity.domain.exceptions import (
    InvalidCredentialsError,
    UserNotFoundError,
)
from personal_finance.contexts.identity.domain.value_objects import Email
from personal_finance.shared.application.ports import EventPublisher
from personal_finance.shared.domain.value_objects import PosixTime, UserId


_logger = logging.getLogger(__name__)


class ErasureIncompleteError(Exception):
    """Something could not be deleted. Raised at the end of a sweep, so that
    whoever watches it finds out; the next sweep tries again."""


class DeleteAccountUseCase:
    """Closes the caller's account and leaves its deletion on record.

    From here on nobody gets in: sessions stop at the next request, and so do
    logging in and resetting the password. The email stays taken until the
    last step, so nobody can register it over data still being deleted.
    """

    def __init__(
        self,
        *,
        users: UserRepository,
        erasures: AccountErasureRepository,
        hasher: PasswordHasher,
        notifier: CredentialNotifier,
        event_publisher: EventPublisher,
    ) -> None:
        self._users = users
        self._erasures = erasures
        self._hasher = hasher
        self._notifier = notifier
        self._event_publisher = event_publisher

    def execute(
        self,
        *,
        caller: AuthenticatedUser,
        command: DeleteAccountCommand,
    ) -> None:
        user = self._users.find_by_email(caller.email)

        if user is None or user.id != caller.user_id or user.is_closed:
            raise UserNotFoundError("No account found for this token")

        if not self._hasher.verify(command.password, user.password_hash):
            raise InvalidCredentialsError("Current password is not correct")

        now = PosixTime.now()
        user.close(now)

        if not self._erasures.open(
            user=user,
            erasure=AccountErasure(user_id=user.id, requested_at=now),
        ):
            raise UserNotFoundError("No account found for this token")

        self._event_publisher.publish(user.pull_events())
        self._tell_what_is_left(user.email)

    def _tell_what_is_left(self, email: Email) -> None:
        try:
            self._notifier.send_account_closed(email=email)
        except Exception:
            # The account is already closed, so answering with an error would
            # be false, and there is nothing to retry: the screen they land on
            # says the most important of these steps too.
            _logger.exception("could not mail the steps left after a deletion")


@dataclasses.dataclass(frozen=True, slots=True, kw_only=True)
class ErasureRun:
    """What one sweep did, for the log line and the tests."""

    pending: int = 0
    # Between the two passes, letting whatever was running finish.
    waiting: int = 0
    finished: int = 0
    failed: int = 0


class SweepAccountErasuresUseCase:
    """Moves every pending erasure as far as it can go, and stops.

    Two passes over every context, some minutes apart: the second picks up
    what a process already past the "is this person erased?" check was still
    writing during the first. Then the credentials, and the account last —
    it is the only thing that leads from the id to the email.

    Every step can be repeated, so a sweep that is cut short needs no repair:
    the next one starts over and finds less to do.
    """

    def __init__(
        self,
        *,
        erasures: AccountErasureRepository,
        contexts: Sequence[ContextDataEraser],
        users: UserRepository,
        directory: AccountContactDirectory,
        credentials: CredentialRecords,
        clock: Callable[[], PosixTime] = PosixTime.now,
    ) -> None:
        self._erasures = erasures
        self._contexts = contexts
        self._users = users
        self._directory = directory
        self._credentials = credentials
        self._clock = clock

    def execute(self, *, deadline: PosixTime) -> ErasureRun:
        """Raises `ErasureIncompleteError` at the end — never halfway — when
        anything failed, so one person's problem never delays another's."""
        pending = self._erasures.list_unfinished()
        waiting = finished = failed = 0

        for erasure in pending:
            if erasure.is_waiting(self._clock()):
                waiting += 1

                continue

            try:
                self._advance(erasure, deadline=deadline)
            except Exception:
                failed += 1
                _logger.exception(
                    "an account could not be erased yet",
                    extra={"user_id": str(erasure.user_id.value)},
                )
            else:
                finished += erasure.stage is ErasureStage.FINISHED

        run = ErasureRun(
            pending=len(pending),
            waiting=waiting,
            finished=finished,
            failed=failed,
        )

        if pending:
            _logger.info("account erasures swept", extra=dataclasses.asdict(run))

        if failed:
            raise ErasureIncompleteError(
                f"{failed} accounts could not be erased; the next sweep tries again",
            )

        return run

    def _advance(self, erasure: AccountErasure, *, deadline: PosixTime) -> None:
        user = _find_by_id(self._directory, self._users, erasure.user_id)

        if not self._erase_everywhere(
            erasure.user_id,
            email=user.email if user is not None else None,
            deadline=deadline,
        ):
            return

        if erasure.first_pass_at is None:
            erasure.complete_first_pass(self._clock())
            self._erasures.save(erasure)

            return

        if user is not None:
            self._credentials.erase(user.email)
            self._users.delete(user)

        erasure.finish(self._clock())
        self._erasures.save(erasure)

    def _erase_everywhere(
        self,
        user_id: UserId,
        *,
        email: Email | None,
        deadline: PosixTime,
    ) -> bool:
        """Whether no context has anything left.

        Every context is asked even when the deadline has passed or another
        one failed: the first thing each does is remember that this person is
        gone, which is what stops new data from arriving.
        """
        nothing_left = True
        failed: list[str] = []

        for context in self._contexts:
            try:
                erased = context.erase(
                    user_id=user_id,
                    email=email,
                    deadline=deadline,
                )
            except Exception:
                _logger.exception(
                    "a context could not erase somebody's data",
                    extra={"user_id": str(user_id.value), "context": context.context},
                )
                failed.append(context.context)
            else:
                nothing_left = nothing_left and erased

        if failed:
            raise ErasureIncompleteError(f"Failed in {', '.join(failed)}")

        return nothing_left


class RepeatAccountErasuresUseCase:
    """Starts every erasure over, after a backup was restored.

    A backup brings back people who had already left, and the accounts of
    those who were halfway out, open again. This only closes and requeues
    them: the sweeps then do what they always do, both passes included.
    """

    def __init__(
        self,
        *,
        erasures: AccountErasureRepository,
        users: UserRepository,
        directory: AccountContactDirectory,
        clock: Callable[[], PosixTime] = PosixTime.now,
    ) -> None:
        self._erasures = erasures
        self._users = users
        self._directory = directory
        self._clock = clock

    def execute(self) -> int:
        """How many start over."""
        erasures = [
            *self._erasures.list_finished(),
            *self._erasures.list_unfinished(),
        ]

        for erasure in erasures:
            user = _find_by_id(self._directory, self._users, erasure.user_id)

            # Before reopening: the restored account may be from before it was
            # closed, and nobody should be able to use it meanwhile.
            if user is not None and not user.is_closed:
                user.close(self._clock())
                self._users.close(user)

            self._erasures.save(erasure.reopened())

        return len(erasures)


def _find_by_id(
    directory: AccountContactDirectory,
    users: UserRepository,
    user_id: UserId,
) -> User | None:
    """The account behind an id, or None once it is gone.

    The directory may lag, and an address can be registered again the moment
    it is free, so what it says is checked against the record itself: nothing
    here may ever touch the account of whoever took the address next.
    """
    contact = directory.find_contact(user_id)

    if contact is None:
        return None

    user = users.find_by_email(Email(contact.email))

    return user if user is not None and user.id == user_id else None
