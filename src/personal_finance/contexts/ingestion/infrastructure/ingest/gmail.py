"""What every use of the deployment's Gmail account over IMAP has in common.

Two things here are Gmail's own and not IMAP's: a message is deleted for real
only from the trash, so deleting means moving it there (`EXPUNGE` alone may
just archive it, depending on the account's settings); and the folders are
found by their special-use mark, because their names follow the language the
account is in — «[Gmail]/Papelera», «[Gmail]/Trash».
"""

from __future__ import annotations

from collections.abc import Generator, Sequence
import contextlib
import dataclasses
from email.message import EmailMessage
from email.utils import getaddresses
import imaplib
import re
import ssl
from typing import TYPE_CHECKING


if TYPE_CHECKING:
    from personal_finance.shared.infrastructure.config.settings import (
        IngestionSettings,
    )


# Bounds every single read from the socket: without one, a connection that
# dies silently would hold a function until it is killed.
_TIMEOUT_SECONDS = 30.0

ALL_MAIL = "\\All"
TRASH = "\\Trash"

_LISTED_FOLDER = re.compile(
    rb"\((?P<marks>[^)]*)\) (?:\"[^\"]*\"|NIL) (?P<name>.+)",
)


class MailboxError(Exception):
    """The mailbox refused something, or is not set up as this needs."""


@dataclasses.dataclass(frozen=True, slots=True, kw_only=True)
class GmailAccount:
    host: str
    port: int
    address: str
    app_password: str = dataclasses.field(repr=False)

    @contextlib.contextmanager
    def connect(self) -> Generator[imaplib.IMAP4]:
        connection = self._open()

        try:
            connection.login(self.address, self.app_password)
            yield connection
        finally:
            with contextlib.suppress(imaplib.IMAP4.error, OSError):
                connection.logout()

    def _open(self) -> imaplib.IMAP4:
        # A verifying context, explicitly: without one `imaplib` checks neither
        # the certificate nor the host name, and the App Password goes to
        # whoever answered.
        return imaplib.IMAP4_SSL(
            self.host,
            self.port,
            ssl_context=ssl.create_default_context(),
            timeout=_TIMEOUT_SECONDS,
        )


def ingest_account(settings: IngestionSettings) -> GmailAccount:
    """The account everybody forwards their bank mail to."""
    return GmailAccount(
        host=settings.ingest_mailbox_host,
        port=settings.ingest_mailbox_port,
        address=settings.ingest_mailbox_address,
        app_password=settings.ingest_mailbox_app_password.get_secret_value(),
    )


def folder_marked(connection: imaplib.IMAP4, mark: str) -> str:
    """The name of the folder carrying a special-use mark."""
    status, folders = connection.list()

    if status != "OK":
        raise MailboxError("The mailbox did not list its folders")

    for folder in folders:
        listed = _LISTED_FOLDER.match(folder) if isinstance(folder, bytes) else None

        if listed and mark.lower() in listed["marks"].decode().lower().split():
            return listed["name"].decode()

    raise MailboxError(
        f"No folder is marked {mark}. In Gmail's settings, under Labels, it "
        "must be shown in IMAP.",
    )


def move_to_trash(connection: imaplib.IMAP4, uids: Sequence[str]) -> None:
    """Move messages out of the selected folder and into the trash."""
    if not uids:
        return

    trash = folder_marked(connection, TRASH)
    status, _ = connection.uid("MOVE", ",".join(uids), trash)

    if status != "OK":
        raise MailboxError("The mailbox refused to move messages to the trash")


def recipient_address(message: EmailMessage) -> str | None:
    """The address this message was actually delivered to.

    `Delivered-To` is what Gmail's own MTA stamps at final delivery — the
    `+alias` that says which user this is — and is more trustworthy than `To`,
    which reflects whatever address a sender or forwarder wrote, not where the
    message actually landed.
    """
    raw = message.get("Delivered-To") or message.get("To")

    return bare_address(str(raw)) if raw is not None else None


def bare_address(text: str) -> str | None:
    """The address out of a header that usually also carries a display name.

    `email.utils.getaddresses` (RFC 2822-aware) rather than a hand-rolled
    `<...>` split: a display name containing a comma or its own `<`/`>` — a
    real thing banks put in a `From` header — would otherwise be misparsed.
    """
    addresses = getaddresses([text])

    if not addresses:
        return None

    _display_name, address = addresses[0]

    return address.strip() or None
