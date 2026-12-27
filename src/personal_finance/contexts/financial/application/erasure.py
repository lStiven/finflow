"""Financial's published answer to "this person deleted their account"."""

from __future__ import annotations

import dataclasses

from personal_finance.contexts.financial.application.ports import (
    ErasedUsers,
    UserData,
)
from personal_finance.shared.domain.value_objects import PosixTime, UserId


@dataclasses.dataclass(frozen=True, slots=True, kw_only=True)
class EraseUserDataCommand:
    user_id: UserId
    # When to stop and leave the rest for another call.
    deadline: PosixTime


class EraseUserDataUseCase:
    """Marks the person as erased, then deletes everything of theirs.

    The marker goes first: from then on a message still in a queue is
    discarded instead of writing back what this is deleting.
    """

    def __init__(self, *, erased: ErasedUsers, data: UserData) -> None:
        self._erased = erased
        self._data = data

    def execute(self, command: EraseUserDataCommand) -> bool:
        """Whether nothing is left. Safe to repeat, and to be cut short."""
        self._erased.add(command.user_id, now=PosixTime.now())

        return self._data.erase(command.user_id, deadline=command.deadline)
