"""Alerts' published answer to "this person deleted their account"."""

from __future__ import annotations

import dataclasses

from personal_finance.contexts.alerts.application.ports import (
    AlertChannelRepository,
    ChannelLinkRepository,
    ErasedUsers,
    Recipients,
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

    The marker goes first, and with it off the recipients' list: from then on
    neither a queued message nor a scheduled job writes to them.

    Three records live outside the person's partition — a chat's reservation,
    a pending link and their place among the recipients — and the first two
    are only found through a channel. So channels go one by one, each after
    what hangs from it, and never with the bulk of the rows.
    """

    def __init__(
        self,
        *,
        erased: ErasedUsers,
        recipients: Recipients,
        channels: AlertChannelRepository,
        links: ChannelLinkRepository,
        data: UserData,
    ) -> None:
        self._erased = erased
        self._recipients = recipients
        self._channels = channels
        self._links = links
        self._data = data

    def execute(self, command: EraseUserDataCommand) -> bool:
        """Whether nothing is left. Safe to repeat, and to be cut short."""
        user_id = command.user_id
        self._erased.add(user_id, now=PosixTime.now())
        self._recipients.forget(user_id)

        for channel in self._channels.list_by_user(user_id):
            if channel.pending_link_hash is not None:
                self._links.discard(channel.pending_link_hash)

            self._channels.delete(user_id=user_id, channel_id=channel.id)

        return self._data.erase(user_id, deadline=command.deadline)
