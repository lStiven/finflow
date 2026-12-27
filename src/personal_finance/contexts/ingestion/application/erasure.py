"""Ingestion's published answer to "this person deleted their account"."""

from __future__ import annotations

import dataclasses

from personal_finance.contexts.ingestion.application.ports import UserData, UserMail
from personal_finance.contexts.ingestion.domain.value_objects import EmailAddress
from personal_finance.shared.domain.value_objects import PosixTime, UserId


@dataclasses.dataclass(frozen=True, slots=True, kw_only=True)
class EraseUserDataCommand:
    user_id: UserId
    # When to stop and leave the rest for another call.
    deadline: PosixTime
    # The person's own address, which is what the mail sent to them is found
    # by. None once their account is gone.
    contact: EmailAddress | None = None


class EraseUserDataUseCase:
    """Deletes the person's address, then what came to it: the stored emails
    first, and the originals in the deployment's own mailbox after.

    No "erased" marker, unlike the contexts downstream: what is queued here
    names a stored email instead of carrying it, so once the row is gone the
    message has nothing to act on, and without the address no new mail is
    attributed to anybody.
    """

    def __init__(self, *, data: UserData, mail: UserMail) -> None:
        self._data = data
        self._mail = mail

    def execute(self, command: EraseUserDataCommand) -> bool:
        """Whether nothing is left. Safe to repeat, and to be cut short."""
        return self._data.erase(
            command.user_id,
            deadline=command.deadline,
        ) and self._mail.erase(
            command.user_id,
            contact=command.contact,
            deadline=command.deadline,
        )
