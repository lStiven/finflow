"""An account somebody asked to delete, from the request to the last row."""

from __future__ import annotations

import dataclasses
from datetime import timedelta
import enum
from typing import Self

from personal_finance.shared.domain.value_objects import PosixTime, UserId


# How long after the first pass the second one waits. Nothing in this system
# runs for more than five minutes, so by then whatever was already past the
# "is this person erased?" check when the marker was written has finished.
SECOND_PASS_DELAY = timedelta(minutes=10)


class ErasureStage(enum.Enum):
    REQUESTED = "requested"
    # Every context said it had nothing left, once.
    FIRST_PASS_DONE = "first_pass_done"
    FINISHED = "finished"


@dataclasses.dataclass(slots=True)
class AccountErasure:
    """How far the deletion of one account has got.

    Holds the id and three dates, and never the email: once finished it is
    what remains of the person, and after restoring a backup it is the list
    of who has to be erased again.
    """

    user_id: UserId
    requested_at: PosixTime
    first_pass_at: PosixTime | None = None
    finished_at: PosixTime | None = None

    @property
    def stage(self) -> ErasureStage:
        if self.finished_at is not None:
            return ErasureStage.FINISHED

        if self.first_pass_at is not None:
            return ErasureStage.FIRST_PASS_DONE

        return ErasureStage.REQUESTED

    def is_waiting(self, now: PosixTime) -> bool:
        """Whether it is still too soon for the second pass."""
        if self.first_pass_at is None:
            return False

        return now.to_datetime() < self.first_pass_at.to_datetime() + SECOND_PASS_DELAY

    def complete_first_pass(self, now: PosixTime) -> None:
        self.first_pass_at = now

    def finish(self, now: PosixTime) -> None:
        self.finished_at = now

    def reopened(self) -> Self:
        """The same erasure from the start, for data that came back."""
        return dataclasses.replace(self, first_pass_at=None, finished_at=None)
