"""Moving somebody's mail to the trash, against a server that speaks IMAP.

A small Gmail behind a real socket, so what is checked is what goes over the
wire: the literal the search is sent as, folder names in another language,
the marks that find them, and which messages end up where.
"""

from __future__ import annotations

from collections.abc import Generator, Iterator
import contextlib
import dataclasses
import imaplib
import re
import socketserver
import threading

import pytest

from personal_finance.contexts.ingestion.domain.value_objects import EmailAddress
from personal_finance.contexts.ingestion.infrastructure.ingest.gmail import (
    GmailAccount,
    MailboxError,
)
from personal_finance.contexts.ingestion.infrastructure.ingest.imap_reader import (
    ImapIngestMailboxReader,
)
from personal_finance.contexts.ingestion.infrastructure.ingest.user_mail import (
    GmailUserMail,
)
from personal_finance.shared.domain.value_objects import PosixTime, UserId


MAILBOX = "finflowtest@gmail.com"
ANA = UserId.from_string("11111111-1111-4111-8111-111111111111")
BRUNO = UserId.from_string("22222222-2222-4222-8222-222222222222")
ANA_ALIAS = f"finflowtest+{ANA.value.hex}@gmail.com"
BRUNO_ALIAS = f"finflowtest+{BRUNO.value.hex}@gmail.com"
ANA_EMAIL = "ana@example.com"
FAR_AWAY = PosixTime.from_epoch_seconds(9_000_000_000)

ALL = '"[Gmail]/Todos"'
TRASH = '"[Gmail]/Papelera"'
FOLDERS = (
    '(\\HasNoChildren) "/" "INBOX"',
    '(\\HasNoChildren \\Sent) "/" "[Gmail]/Enviados"',
    f'(\\All \\HasNoChildren) "/" {ALL}',
    # A label somebody called like the trash of another language.
    '(\\HasNoChildren) "/" "Trash"',
    f'(\\HasNoChildren \\Trash) "/" {TRASH}',
)


@dataclasses.dataclass(slots=True)
class Message:
    headers: str
    folder: str = ALL
    seen: bool = False


@dataclasses.dataclass(slots=True)
class Gmail:
    """One account: its messages by UID, and everything it was told."""

    messages: dict[int, Message]
    folders: tuple[str, ...] = FOLDERS
    commands: list[str] = dataclasses.field(default_factory=list[str])
    refuses: str | None = None
    port: int = 0

    def in_trash(self) -> set[int]:
        return {
            uid for uid, message in self.messages.items() if message.folder == TRASH
        }

    def answer(self, tag: str, line: str, literal: bytes) -> bytes:
        self.commands.append(line)
        verb, _, rest = line.partition(" ")

        if self.refuses is not None and self.refuses in line:
            return f"{tag} NO not today\r\n".encode()

        if verb == "UID":
            verb, _, rest = rest.partition(" ")

        untagged = b""

        if verb == "CAPABILITY":
            untagged = b"* CAPABILITY IMAP4rev1 X-GM-EXT-1 MOVE\r\n"
        elif verb == "LIST":
            untagged = "".join(
                f"* LIST {folder}\r\n" for folder in self.folders
            ).encode()
        elif verb == "SELECT":
            untagged = b"* 1 EXISTS\r\n"
        elif verb == "SEARCH":
            uids = self._search(rest, literal.decode())
            untagged = f"* SEARCH {' '.join(map(str, uids))}\r\n".encode()
        elif verb == "FETCH":
            untagged = self._fetch(rest)
        elif verb == "STORE":
            for uid in rest.split()[0].split(","):
                self.messages[int(uid)].seen = True
        elif verb == "MOVE":
            uids, _, folder = rest.partition(" ")

            for uid in uids.split(","):
                self.messages[int(uid)].folder = folder

        return untagged + f"{tag} OK done\r\n".encode()

    def _search(self, criteria: str, raw: str) -> list[int]:
        if "UNSEEN" in criteria:
            return [
                uid
                for uid, message in self.messages.items()
                if not message.seen and message.folder != TRASH
            ]

        assert criteria.startswith("CHARSET UTF-8 X-GM-RAW")
        # Gmail matches words and not addresses, and this one is as loose as
        # it could ever be: anything sharing a word with what was asked.
        words = set(re.findall(r"[a-z0-9]{3,}", raw.lower())) - {"deliveredto", "from"}

        return [
            uid
            for uid, message in self.messages.items()
            if message.folder != TRASH
            and any(word in message.headers.lower() for word in words)
        ]

    def _fetch(self, rest: str) -> bytes:
        uids, _, parts = rest.partition(" ")
        name = parts.strip("()").replace(".PEEK", "")
        answer = b""

        for uid in uids.split(","):
            content = self.messages[int(uid)].headers.encode() + b"\r\n\r\nhola"
            answer += (
                f"* {uid} FETCH (UID {uid} {name} {{{len(content)}}}\r\n".encode()
                + content
                + b")\r\n"
            )

        return answer


def _headers(*, to: str, sender: str, delivered_to: str | None = None) -> str:
    lines = [f"From: {sender}", f"To: {to}", "Message-ID: <shared@bank.com>"]

    if delivered_to is not None:
        lines.insert(0, f"Delivered-To: {delivered_to}")

    return "\r\n".join(lines)


@contextlib.contextmanager
def _serving(gmail: Gmail) -> Generator[None]:
    class Connection(socketserver.StreamRequestHandler):
        def handle(self) -> None:
            self.wfile.write(b"* OK Gimap ready\r\n")

            while received := self.rfile.readline():
                tag, _, line = received.decode().rstrip("\r\n").partition(" ")
                literal = b""

                if size := re.search(r" \{(\d+)\}$", line):
                    self.wfile.write(b"+ go ahead\r\n")
                    literal = self.rfile.read(int(size[1]))
                    self.rfile.readline()
                    line = line[: size.start()]

                self.wfile.write(gmail.answer(tag, line, literal))

                if line == "LOGOUT":
                    return

    with socketserver.ThreadingTCPServer(("127.0.0.1", 0), Connection) as server:
        gmail.port = server.server_address[1]
        threading.Thread(target=server.serve_forever, args=(0.02,), daemon=True).start()

        try:
            yield
        finally:
            server.shutdown()


@dataclasses.dataclass(frozen=True, slots=True, kw_only=True)
class PlainAccount(GmailAccount):
    """The same account without TLS, which the server above does not speak."""

    def _open(self) -> imaplib.IMAP4:
        return imaplib.IMAP4(self.host, self.port, timeout=5)


@pytest.fixture
def gmail() -> Iterator[Gmail]:
    bank = '"Bancolombia, Alertas" <alertas@bank.com>'
    account = Gmail(
        messages={
            1: Message(_headers(to=ANA_EMAIL, delivered_to=ANA_ALIAS, sender=bank)),
            # Written straight to the alias, with no Delivered-To.
            2: Message(_headers(to=ANA_ALIAS.upper(), sender=bank)),
            3: Message(_headers(to="b@x.com", delivered_to=BRUNO_ALIAS, sender=bank)),
            # Mentions Ana's alias and was delivered to Bruno's.
            4: Message(_headers(to=ANA_ALIAS, delivered_to=BRUNO_ALIAS, sender=bank)),
            # The codes and links sent to each of them.
            5: Message(_headers(to=ANA_EMAIL, sender=f"Finflow <{MAILBOX}>")),
            6: Message(_headers(to="bruno@example.com", sender=MAILBOX)),
            # Addresses that contain hers.
            7: Message(_headers(to=f"x{ANA_EMAIL}", sender=MAILBOX)),
            8: Message(_headers(to=f"{ANA_EMAIL}.co", sender=MAILBOX)),
            # Sent to both: it is Bruno's as well.
            9: Message(_headers(to=f"{ANA_EMAIL}, bruno@example.com", sender=MAILBOX)),
            # From her, not to her.
            10: Message(_headers(to=MAILBOX, sender=ANA_EMAIL)),
            # Google writing to the account itself.
            11: Message(
                _headers(
                    to=MAILBOX, delivered_to=MAILBOX, sender="no-reply@google.com"
                ),
            ),
        },
    )

    with _serving(account):
        yield account


def _account(gmail: Gmail) -> PlainAccount:
    return PlainAccount(
        host="127.0.0.1",
        port=gmail.port,
        address=MAILBOX,
        app_password="secret",
    )


def _mail(gmail: Gmail, *, clock: Iterator[int] | None = None) -> GmailUserMail:
    account = _account(gmail)

    return GmailUserMail(
        received=account,
        sent=account,
        sender=EmailAddress(MAILBOX),
        base_address=EmailAddress(MAILBOX),
        now=(
            PosixTime.now
            if clock is None
            else lambda: PosixTime.from_epoch_seconds(next(clock))
        ),
    )


def test_only_what_is_exactly_theirs_goes_to_the_trash(gmail: Gmail) -> None:
    done = _mail(gmail).erase(
        ANA,
        contact=EmailAddress(ANA_EMAIL),
        deadline=FAR_AWAY,
    )

    assert done
    assert gmail.in_trash() == {1, 2, 5}
    # Moved, never expunged or flagged as deleted.
    assert not any("EXPUNGE" in line or "\\Deleted" in line for line in gmail.commands)


def test_repeating_moves_nothing_else(gmail: Gmail) -> None:
    for _ in range(2):
        _mail(gmail).erase(ANA, contact=EmailAddress(ANA_EMAIL), deadline=FAR_AWAY)

    assert gmail.in_trash() == {1, 2, 5}
    assert sum("MOVE" in line for line in gmail.commands) == 2


def test_without_their_address_only_the_received_mail_goes(gmail: Gmail) -> None:
    assert _mail(gmail).erase(ANA, contact=None, deadline=FAR_AWAY)

    assert gmail.in_trash() == {1, 2}


def test_an_address_with_odd_characters_neither_breaks_nor_widens_the_search(
    gmail: Gmail,
) -> None:
    odd = 'ñandú"} in:anywhere {"@example.com'

    assert _mail(gmail).erase(ANA, contact=EmailAddress(odd), deadline=FAR_AWAY)

    assert gmail.in_trash() == {1, 2}


def test_many_messages_go_in_batches_and_stop_at_the_deadline(gmail: Gmail) -> None:
    for uid in range(100, 220):
        gmail.messages[uid] = Message(
            _headers(to="x@x.com", delivered_to=ANA_ALIAS, sender="a@bank.com"),
        )

    deadline = PosixTime.from_epoch_seconds(10)

    # The clock runs out between the second batch and the third.
    assert not _mail(gmail, clock=iter([0, 1, 2, 10])).erase(
        ANA,
        contact=None,
        deadline=deadline,
    )
    assert 0 < len(gmail.in_trash()) < 122

    assert _mail(gmail).erase(ANA, contact=None, deadline=FAR_AWAY)
    assert gmail.in_trash() == {1, 2, *range(100, 220)}


def test_past_the_deadline_it_does_not_even_connect(gmail: Gmail) -> None:
    assert not _mail(gmail, clock=iter([10])).erase(
        ANA,
        contact=None,
        deadline=PosixTime.from_epoch_seconds(10),
    )

    assert gmail.commands == []


@pytest.mark.parametrize("mark", ["\\Trash", "\\All"])
def test_a_folder_hidden_from_imap_is_said_out_loud(gmail: Gmail, mark: str) -> None:
    """«Mostrar en IMAP» unticked in Gmail's settings. Taking it for an empty
    mailbox would report as deleted what is still there."""
    gmail.folders = tuple(folder for folder in FOLDERS if mark not in folder)

    with pytest.raises(MailboxError, match=re.escape(mark)):
        _mail(gmail).erase(ANA, contact=None, deadline=FAR_AWAY)

    assert gmail.in_trash() == set()


@pytest.mark.parametrize("command", ["SEARCH", "FETCH", "MOVE", "SELECT", "LIST"])
def test_a_refusal_is_never_taken_for_an_empty_mailbox(
    gmail: Gmail,
    command: str,
) -> None:
    gmail.refuses = command

    with pytest.raises(MailboxError):
        _mail(gmail).erase(ANA, contact=None, deadline=FAR_AWAY)

    assert gmail.in_trash() == set()


def test_the_reader_discards_one_copy_of_an_email_two_people_forwarded(
    gmail: Gmail,
) -> None:
    """Both copies keep the bank's Message-ID; only the address tells them
    apart, and only one of the two owners has left."""
    gmail.messages = {uid: gmail.messages[uid] for uid in (1, 3)}
    reader = ImapIngestMailboxReader(account=_account(gmail))
    hers, his = sorted(reader.fetch_new(), key=lambda email: email.recipient.value)
    assert (hers.recipient.value, his.recipient.value) == (ANA_ALIAS, BRUNO_ALIAS)
    assert hers.message_id == his.message_id

    reader.ack([his])
    reader.discard([hers])

    assert gmail.in_trash() == {1}
    assert gmail.messages[3].seen
    assert not gmail.messages[1].seen


def test_what_the_mailbox_would_not_trash_can_still_be_acknowledged(
    gmail: Gmail,
) -> None:
    gmail.messages = {1: gmail.messages[1]}
    gmail.refuses = "MOVE"
    reader = ImapIngestMailboxReader(account=_account(gmail))
    emails = reader.fetch_new()

    with pytest.raises(MailboxError):
        reader.discard(emails)

    reader.ack(emails)

    assert gmail.messages[1].seen
    assert gmail.in_trash() == set()


@pytest.mark.parametrize(
    "broken",
    [
        "Content-Type: text/plain; charset=x-bogus\r\n",
        "Content-Type: multipart/mixed\r\n",
        "Message-ID: \r\n",
        "Date: nonsense\r\n",
    ],
)
def test_one_broken_message_never_stops_the_others(gmail: Gmail, broken: str) -> None:
    """Anybody can write to the mailbox, approved or not."""
    good = gmail.messages[3]
    gmail.messages = {1: Message(broken + gmail.messages[1].headers), 3: good}

    recipients = {
        email.recipient.value
        for email in ImapIngestMailboxReader(account=_account(gmail)).fetch_new()
    }

    assert BRUNO_ALIAS in recipients


def test_an_address_header_nobody_can_read_never_stops_the_others(
    gmail: Gmail,
) -> None:
    broken = _headers(to=ANA_EMAIL, delivered_to=ANA_ALIAS, sender='"x" <a@b.co>, :)')
    gmail.messages = {1: Message(broken), 3: gmail.messages[3]}

    emails = ImapIngestMailboxReader(account=_account(gmail)).fetch_new()

    assert [email.recipient.value for email in emails] == [BRUNO_ALIAS]


def test_an_unreadable_header_never_blocks_an_erasure(gmail: Gmail) -> None:
    gmail.messages[12] = Message(_headers(to=f"{ANA_ALIAS}, :)", sender=MAILBOX))

    assert _mail(gmail).erase(ANA, contact=None, deadline=FAR_AWAY)
    assert gmail.in_trash() == {1, 2}
