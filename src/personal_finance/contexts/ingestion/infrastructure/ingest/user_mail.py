"""Finding one person's mail in the deployment's own account, to delete it.

The search only proposes. Gmail matches words, not addresses, and its search
may return more than was asked for, so the headers of every candidate are read
and compared whole before anything moves: a message that is not provably this
person's stays where it is.
"""

from __future__ import annotations

from collections.abc import Callable, Sequence
from email import message_from_bytes, policy
from email.message import EmailMessage
from email.utils import getaddresses
import imaplib
import itertools
import logging
import re
from typing import cast

from personal_finance.contexts.ingestion.domain.forwarding import forwarding_address
from personal_finance.contexts.ingestion.domain.value_objects import EmailAddress
from personal_finance.contexts.ingestion.infrastructure.ingest.gmail import (
    ALL_MAIL,
    GmailAccount,
    MailboxError,
    bare_address,
    folder_marked,
    move_to_trash,
    recipient_address,
)
from personal_finance.shared.domain.value_objects import PosixTime, UserId


_logger = logging.getLogger(__name__)

# Messages looked at and moved together, between one look at the clock and
# the next.
_BATCH_SIZE = 50
_UID = re.compile(rb"\bUID (\d+)")
_HEADERS = "(BODY.PEEK[HEADER.FIELDS (DELIVERED-TO TO CC FROM)])"


class GmailUserMail:
    """`UserMail` over the account that receives and the one that sends.

    They are usually the same Gmail account; the deployment allows two.
    """

    def __init__(
        self,
        *,
        received: GmailAccount,
        sent: GmailAccount,
        sender: EmailAddress,
        base_address: EmailAddress,
        now: Callable[[], PosixTime] = PosixTime.now,
    ) -> None:
        self._received = received
        self._sent = sent
        # What the `From` says, which need not be what the account logs in as.
        self._sender = sender
        self._base_address = base_address
        self._now = now

    def erase(
        self,
        user_id: UserId,
        *,
        contact: EmailAddress | None,
        deadline: PosixTime,
    ) -> bool:
        alias = forwarding_address(base=self._base_address, user_id=user_id)

        if not self._trash(
            self._received,
            query=f'{{deliveredto:"{alias.value}" to:"{alias.value}"}}',
            belongs=lambda message: _is(recipient_address(message), alias.value),
            deadline=deadline,
        ):
            return False

        if contact is None:
            return True

        sender = self._sender.value
        # Quotes would close the ones around it and change the question.
        searched = contact.value.replace('"', "")

        return self._trash(
            self._sent,
            query=f'from:"{sender}" to:"{searched}"',
            belongs=lambda message: _was_sent_only_to(
                message,
                sender=sender,
                recipient=contact.value,
            ),
            deadline=deadline,
        )

    def _trash(
        self,
        account: GmailAccount,
        *,
        query: str,
        belongs: Callable[[EmailMessage], bool],
        deadline: PosixTime,
    ) -> bool:
        if self._is_past(deadline):
            return False

        with account.connect() as connection:
            # All Mail and not the inbox: it holds what was archived and what
            # was sent as well.
            status, _ = connection.select(folder_marked(connection, ALL_MAIL))

            if status != "OK":
                raise MailboxError("The mailbox did not open its All Mail folder")

            found = _search(connection, query)
            moved = 0

            for batch in itertools.batched(found, _BATCH_SIZE, strict=False):
                if self._is_past(deadline):
                    return False

                theirs = [
                    uid
                    for uid, message in _headers(connection, batch).items()
                    if _provably(belongs, message)
                ]
                move_to_trash(connection, theirs)
                moved += len(theirs)

        if found:
            _logger.info(
                "mail moved to the trash",
                extra={"found": len(found), "moved": moved},
            )

        return True

    def _is_past(self, deadline: PosixTime) -> bool:
        return self._now().to_datetime() >= deadline.to_datetime()


class NoUserMail:
    """`UserMail` for a developer's machine, which owns no mailbox."""

    def erase(
        self,
        user_id: UserId,
        *,
        contact: EmailAddress | None,
        deadline: PosixTime,
    ) -> bool:
        return True


def _search(connection: imaplib.IMAP4, query: str) -> Sequence[str]:
    # As a literal, not a quoted string: an address may hold characters that
    # a quoted one does not admit.
    connection.literal = query.encode()  # pyright: ignore[reportAttributeAccessIssue]
    status, data = connection.uid("SEARCH", "CHARSET", "UTF-8", "X-GM-RAW")

    if status != "OK":
        raise MailboxError("The mailbox refused the search")

    return data[0].decode().split() if data and data[0] else ()


def _headers(
    connection: imaplib.IMAP4,
    uids: Sequence[str],
) -> dict[str, EmailMessage]:
    status, data = connection.uid("FETCH", ",".join(uids), _HEADERS)

    if status != "OK":
        raise MailboxError("The mailbox did not return the headers asked for")

    messages: dict[str, EmailMessage] = {}

    for part in cast("list[bytes | tuple[bytes, bytes]]", data):
        if not isinstance(part, tuple):
            continue

        description, headers = part
        uid = _UID.search(description)

        if uid is not None:
            messages[uid[1].decode()] = message_from_bytes(
                headers,
                policy=policy.default,
            )

    if len(messages) != len(uids):
        # Better to fail and say so than to report as clean a mailbox where
        # some messages were never looked at.
        raise MailboxError("Some messages came back without their headers")

    return messages


def _provably(belongs: Callable[[EmailMessage], bool], message: EmailMessage) -> bool:
    """Whether the headers say so. Ones that cannot even be read do not, and
    must not keep the rest of somebody's mail from being deleted either."""
    try:
        return belongs(message)
    except Exception as error:
        _logger.warning(
            "unreadable headers; message left in place",
            extra={"error": type(error).__name__},
        )

        return False


def _is(found: str | None, expected: str) -> bool:
    return found is not None and found.lower() == expected.lower()


def _was_sent_only_to(message: EmailMessage, *, sender: str, recipient: str) -> bool:
    """Codes, links and notices go to one person. Anything addressed to more
    than one belongs to the others too."""
    addressed = getaddresses(
        [str(value) for name in ("To", "Cc") for value in message.get_all(name, [])],
    )

    return (
        _is(bare_address(str(message.get("From", ""))), sender)
        and len(addressed) == 1
        and _is(addressed[0][1], recipient)
    )
