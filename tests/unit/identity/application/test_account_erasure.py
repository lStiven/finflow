from collections.abc import Sequence
from datetime import timedelta

import pytest

from personal_finance.contexts.identity.application.account_erasure import (
    DeleteAccountUseCase,
    ErasureIncompleteError,
    RepeatAccountErasuresUseCase,
    SweepAccountErasuresUseCase,
)
from personal_finance.contexts.identity.application.commands import (
    DeleteAccountCommand,
)
from personal_finance.contexts.identity.application.contacts import AccountContact
from personal_finance.contexts.identity.application.ports import AuthenticatedUser
from personal_finance.contexts.identity.domain.entities import User
from personal_finance.contexts.identity.domain.erasure import (
    SECOND_PASS_DELAY,
    AccountErasure,
    ErasureStage,
)
from personal_finance.contexts.identity.domain.events import AccountClosed
from personal_finance.contexts.identity.domain.exceptions import (
    InvalidCredentialsError,
    UserNotFoundError,
)
from personal_finance.contexts.identity.domain.value_objects import (
    Email,
    PasswordHash,
)
from personal_finance.shared.domain.events import Event
from personal_finance.shared.domain.value_objects import PosixTime, UserId


EMAIL = Email("ana@example.com")
PASSWORD = "una frase larga"
START = PosixTime.from_epoch_seconds(1_800_000_000)
DEADLINE = PosixTime.from_epoch_seconds(1_900_000_000)


def _user(email: Email = EMAIL) -> User:
    user = User.register(
        email=email,
        password_hash=PasswordHash(f"hashed:{PASSWORD}"),
        registered_at=START,
    )
    user.pull_events()

    return user


class FakeHasher:
    def hash(self, password: str) -> PasswordHash:
        return PasswordHash(f"hashed:{password}")

    def verify(self, password: str, hashed: PasswordHash) -> bool:
        return hashed.value == f"hashed:{password}"


class RecordingEventPublisher:
    def __init__(self) -> None:
        self.events: list[Event] = []

    def publish(self, events: Sequence[Event]) -> None:
        self.events.extend(events)


class Notifier:
    """Only the mail this file is about; anything else would be a mistake."""

    def __init__(self, *, fails: bool = False) -> None:
        self._fails = fails
        self.closed: list[Email] = []

    def send_account_closed(self, *, email: Email) -> None:
        if self._fails:
            raise RuntimeError("the mail server is down")

        self.closed.append(email)

    def send_verification_code(
        self,
        *,
        email: Email,
        code: str,
        expires_in_minutes: int,
    ) -> None:
        raise NotImplementedError

    def send_registration_notice_for_existing_account(self, *, email: Email) -> None:
        raise NotImplementedError

    def send_registration_notice_for_account_being_deleted(
        self,
        *,
        email: Email,
    ) -> None:
        raise NotImplementedError

    def send_password_reset(
        self,
        *,
        email: Email,
        link: str,
        expires_in_minutes: int,
    ) -> None:
        raise NotImplementedError

    def send_password_reset_for_unknown_account(self, *, email: Email) -> None:
        raise NotImplementedError


class Users:
    """Accounts by address, and an index by id that may lag behind them."""

    def __init__(self, *users: User) -> None:
        self.by_email = {user.email: user for user in users}
        self.index = {user.id: user.email for user in users}

    def add_if_new(self, user: User) -> User | None:
        raise NotImplementedError

    def find_by_email(self, email: Email) -> User | None:
        return self.by_email.get(email)

    def rename(self, user: User) -> bool:
        raise NotImplementedError

    def change_password(self, user: User) -> bool:
        raise NotImplementedError

    def close(self, user: User) -> bool:
        self.by_email[user.email] = user

        return True

    def delete(self, user: User) -> None:
        del self.by_email[user.email]

    def find_contact(self, user_id: UserId) -> AccountContact | None:
        email = self.index.get(user_id)

        return (
            AccountContact(user_id=user_id, email=email.value, name=None)
            if email is not None
            else None
        )


class Erasures:
    def __init__(self, *erasures: AccountErasure) -> None:
        self.stored = {erasure.user_id: erasure for erasure in erasures}
        self.refuses = False

    def open(self, *, user: User, erasure: AccountErasure) -> bool:
        assert user.is_closed

        if self.refuses:
            return False

        self.stored[erasure.user_id] = erasure

        return True

    def list_unfinished(self) -> list[AccountErasure]:
        return [
            erasure
            for erasure in self.stored.values()
            if erasure.stage is not ErasureStage.FINISHED
        ]

    def list_finished(self) -> list[AccountErasure]:
        return [
            erasure
            for erasure in self.stored.values()
            if erasure.stage is ErasureStage.FINISHED
        ]

    def save(self, erasure: AccountErasure) -> None:
        self.stored[erasure.user_id] = erasure


class Context:
    def __init__(self, *answers: bool | Exception, name: str = "one") -> None:
        self._answers = list(answers)
        self._name = name
        self.asked: list[tuple[UserId, Email | None]] = []

    @property
    def context(self) -> str:
        return self._name

    def erase(
        self,
        *,
        user_id: UserId,
        email: Email | None,
        deadline: PosixTime,
    ) -> bool:
        assert deadline == DEADLINE
        self.asked.append((user_id, email))
        answer = self._answers.pop(0) if self._answers else True

        if isinstance(answer, Exception):
            raise answer

        return answer


class Credentials:
    def __init__(self) -> None:
        self.erased: list[Email] = []

    def erase(self, email: Email) -> None:
        self.erased.append(email)


class Clock:
    def __init__(self) -> None:
        self.now = START

    def __call__(self) -> PosixTime:
        return self.now

    def advance(self, by: timedelta) -> None:
        self.now = PosixTime.from_datetime(self.now.to_datetime() + by)


def _caller(user: User) -> AuthenticatedUser:
    return AuthenticatedUser(user_id=user.id, email=user.email, name=user.name)


def _delete(
    users: Users,
    erasures: Erasures,
    publisher: RecordingEventPublisher | None = None,
    notifier: Notifier | None = None,
) -> DeleteAccountUseCase:
    return DeleteAccountUseCase(
        users=users,
        erasures=erasures,
        hasher=FakeHasher(),
        notifier=notifier or Notifier(),
        event_publisher=publisher or RecordingEventPublisher(),
    )


def _sweep(
    users: Users,
    erasures: Erasures,
    *contexts: Context,
    clock: Clock,
    credentials: Credentials | None = None,
) -> SweepAccountErasuresUseCase:
    return SweepAccountErasuresUseCase(
        erasures=erasures,
        contexts=contexts,
        users=users,
        directory=users,
        credentials=credentials or Credentials(),
        clock=clock,
    )


def _asked_by(user: User) -> AccountErasure:
    return AccountErasure(user_id=user.id, requested_at=START)


def test_asking_closes_the_account_and_leaves_the_erasure_on_record() -> None:
    user = _user()
    erasures = Erasures()
    publisher = RecordingEventPublisher()

    _delete(Users(user), erasures, publisher).execute(
        caller=_caller(user),
        command=DeleteAccountCommand(password=PASSWORD),
    )

    assert erasures.stored[user.id].stage is ErasureStage.REQUESTED
    assert [type(event) for event in publisher.events] == [AccountClosed]
    # What is announced must not outlive the person either.
    assert EMAIL.value not in repr(publisher.events)


def test_the_steps_left_are_mailed_to_whoever_leaves() -> None:
    user = _user()
    notifier = Notifier()

    _delete(Users(user), Erasures(), notifier=notifier).execute(
        caller=_caller(user),
        command=DeleteAccountCommand(password=PASSWORD),
    )

    assert notifier.closed == [EMAIL]


def test_a_mail_that_cannot_be_sent_does_not_undo_the_closing() -> None:
    user = _user()
    erasures = Erasures()

    _delete(Users(user), erasures, notifier=Notifier(fails=True)).execute(
        caller=_caller(user),
        command=DeleteAccountCommand(password=PASSWORD),
    )

    assert erasures.stored[user.id].stage is ErasureStage.REQUESTED


def test_the_wrong_password_closes_nothing() -> None:
    user = _user()
    erasures = Erasures()
    notifier = Notifier()

    with pytest.raises(InvalidCredentialsError):
        _delete(Users(user), erasures, notifier=notifier).execute(
            caller=_caller(user),
            command=DeleteAccountCommand(password="otra"),
        )

    assert erasures.stored == {}
    assert notifier.closed == []
    assert not user.is_closed


def test_a_session_from_before_the_address_changed_hands_deletes_nobody() -> None:
    old, new = _user(), _user()
    erasures = Erasures()

    with pytest.raises(UserNotFoundError):
        _delete(Users(new), erasures).execute(
            caller=_caller(old),
            command=DeleteAccountCommand(password=PASSWORD),
        )

    assert erasures.stored == {}
    assert not new.is_closed


def test_losing_the_race_against_another_request_is_not_a_success() -> None:
    user = _user()
    erasures = Erasures()
    erasures.refuses = True
    publisher = RecordingEventPublisher()

    with pytest.raises(UserNotFoundError):
        _delete(Users(user), erasures, publisher).execute(
            caller=_caller(user),
            command=DeleteAccountCommand(password=PASSWORD),
        )

    assert publisher.events == []


def test_two_passes_and_the_account_goes_last() -> None:
    user = _user()
    users, erasures = Users(user), Erasures(_asked_by(user))
    context, credentials, clock = Context(), Credentials(), Clock()
    sweep = _sweep(users, erasures, context, clock=clock, credentials=credentials)

    first = sweep.execute(deadline=DEADLINE)

    assert (first.pending, first.finished) == (1, 0)
    assert erasures.stored[user.id].stage is ErasureStage.FIRST_PASS_DONE
    assert users.by_email
    assert credentials.erased == []

    clock.advance(SECOND_PASS_DELAY - timedelta(seconds=1))
    assert sweep.execute(deadline=DEADLINE).waiting == 1
    assert len(context.asked) == 1

    clock.advance(timedelta(seconds=1))
    assert sweep.execute(deadline=DEADLINE).finished == 1
    assert context.asked == [(user.id, EMAIL)] * 2
    assert users.by_email == {}
    assert credentials.erased == [EMAIL]

    assert sweep.execute(deadline=DEADLINE).pending == 0


def test_the_first_pass_is_not_over_while_anybody_has_something_left() -> None:
    user = _user()
    erasures = Erasures(_asked_by(user))
    slow, quick = Context(False, True, name="slow"), Context(name="quick")
    sweep = _sweep(Users(user), erasures, slow, quick, clock=Clock())

    sweep.execute(deadline=DEADLINE)

    assert erasures.stored[user.id].stage is ErasureStage.REQUESTED
    # Asked all the same: the first thing it does is close its door.
    assert len(quick.asked) == 1

    sweep.execute(deadline=DEADLINE)

    assert erasures.stored[user.id].stage is ErasureStage.FIRST_PASS_DONE


def test_one_failure_stops_neither_the_other_contexts_nor_the_other_people() -> None:
    ana, bruno = _user(), _user(Email("bruno@example.com"))
    erasures = Erasures(_asked_by(ana), _asked_by(bruno))
    broken = Context(RuntimeError("down"), name="broken")
    healthy = Context(name="healthy")

    with pytest.raises(ErasureIncompleteError):
        _sweep(
            Users(ana, bruno),
            erasures,
            broken,
            healthy,
            clock=Clock(),
        ).execute(deadline=DEADLINE)

    assert [user_id for user_id, _ in healthy.asked] == [ana.id, bruno.id]
    assert erasures.stored[ana.id].stage is ErasureStage.REQUESTED
    assert erasures.stored[bruno.id].stage is ErasureStage.FIRST_PASS_DONE


def test_a_lagging_index_never_leads_to_whoever_took_the_address_next() -> None:
    """The old id still points at an address that somebody else has by now."""
    gone, newcomer = _user(), _user()
    users = Users(newcomer)
    users.index[gone.id] = EMAIL
    erasures = Erasures(
        AccountErasure(user_id=gone.id, requested_at=START, first_pass_at=START),
    )
    context, credentials, clock = Context(), Credentials(), Clock()
    clock.advance(SECOND_PASS_DELAY)

    _sweep(users, erasures, context, clock=clock, credentials=credentials).execute(
        deadline=DEADLINE,
    )

    # Not even their mail: the contexts are told there is no address left.
    assert context.asked == [(gone.id, None)]
    assert credentials.erased == []
    assert users.by_email == {EMAIL: newcomer}


def test_repeating_starts_over_and_closes_what_a_backup_brought_back() -> None:
    returned, never_back = _user(), _user(Email("bruno@example.com"))
    pending = _user(Email("carla@example.com"))
    users = Users(returned, pending)
    erasures = Erasures(
        *(
            AccountErasure(
                user_id=user.id,
                requested_at=START,
                first_pass_at=START,
                finished_at=START,
            )
            for user in (returned, never_back)
        ),
        AccountErasure(user_id=pending.id, requested_at=START, first_pass_at=START),
    )

    reopened = RepeatAccountErasuresUseCase(
        erasures=erasures,
        users=users,
        directory=users,
        clock=Clock(),
    ).execute()

    assert reopened == 3
    assert users.by_email[EMAIL].is_closed
    assert erasures.stored[returned.id].stage is ErasureStage.REQUESTED
    # Halfway out, and the backup opened their account again: closed, and both
    # passes over what came back.
    assert users.by_email[pending.email].is_closed
    assert erasures.stored[pending.id].stage is ErasureStage.REQUESTED


def test_repeating_never_closes_the_account_that_took_the_address() -> None:
    gone, newcomer = _user(), _user()
    users = Users(newcomer)
    users.index[gone.id] = EMAIL
    erasures = Erasures(
        AccountErasure(user_id=gone.id, requested_at=START, finished_at=START),
    )

    RepeatAccountErasuresUseCase(
        erasures=erasures,
        users=users,
        directory=users,
        clock=Clock(),
    ).execute()

    assert not newcomer.is_closed
