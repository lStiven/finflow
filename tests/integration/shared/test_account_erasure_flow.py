"""Deleting an account, end to end, over every table this app provisions.

The real application on moto: accounts are created over HTTP, bank mail goes
through the real workers and the real bus, and the deletion runs through its
own Lambda handler. What is checked is never a list of rows somebody
remembered to write down: every table is read whole, before and after.

Two promises, and each test holds both. Nothing of whoever left remains but
what is declared here; and nothing of anybody else changes, to the last
attribute.
"""

from __future__ import annotations

from collections.abc import Callable, Generator, Iterator
import contextlib
import dataclasses
import datetime as dt
import json
import sys
from typing import TYPE_CHECKING, cast
import uuid

from fastapi.testclient import TestClient
from moto import mock_aws
from pydantic_settings import BaseSettings
import pytest

from personal_finance.api.main import create_app
from personal_finance.contexts.alerts.presentation.awslambda import (
    alerts_handler,
    bill_reminders_handler,
    weekly_summary_handler,
)
from personal_finance.contexts.financial.presentation.awslambda import financial_handler
from personal_finance.contexts.identity.application.account_erasure import (
    ErasureIncompleteError,
)
from personal_finance.contexts.identity.presentation.awslambda import (
    account_erasures_handler,
)
from personal_finance.contexts.identity.presentation.cli import (
    repeat_account_erasures,
    run_account_erasures,
)
from personal_finance.contexts.identity.presentation.cli.verification_tickets import (
    issue_registration_ticket,
)
from personal_finance.contexts.ingestion.application.commands import (
    ReceiveBankNotificationCommand,
)
from personal_finance.contexts.ingestion.application.handlers import ReceiveOutcome
from personal_finance.contexts.ingestion.domain.value_objects import (
    EmailAddress,
    EmailMessageId,
)
from personal_finance.contexts.ingestion.infrastructure.persistence.model_standing_dynamodb import (  # noqa: E501
    standing_key,
)
from personal_finance.contexts.ingestion.infrastructure.persistence.model_usage_dynamodb import (  # noqa: E501
    usage_key,
)
from personal_finance.contexts.ingestion.presentation.awslambda import parse_handler
from personal_finance.contexts.ingestion.presentation.http.router import (
    get_use_case as get_intake_use_case,
)
from personal_finance.contexts.merchant.presentation.awslambda import merchant_handler
from personal_finance.shared.domain.value_objects import PosixTime, UserId
from personal_finance.shared.infrastructure.aws.paced_deletion import PacedRowDeleter
from personal_finance.shared.infrastructure.aws.provisioning import provision
from personal_finance.shared.infrastructure.aws.session import (
    get_dynamodb_client,
    get_sqs_client,
)
from personal_finance.shared.infrastructure.config import settings as settings_module
from personal_finance.shared.infrastructure.messaging.lambda_batch import SQSEvent


if TYPE_CHECKING:
    from mypy_boto3_dynamodb.type_defs import AttributeValueTypeDef


BANK_DOMAIN = "an.notificacionesbancolombia.com"
PASSWORD = "una frase larga de verdad"
MAILBOX = "finflowtest@gmail.com"
WEBHOOK_SECRET = "webhook-secret-of-the-tests"
ELEVEN_MINUTES = dt.timedelta(minutes=11)

# Every table this app provisions, and what the deletion does with it. A table
# that is missing here fails a test on purpose: whoever adds one has to decide
# how a person is erased from it, and write it down.
HOW_EACH_TABLE_IS_ERASED = {
    "users": "the account, last of all",
    "credential_challenges": "verify#, reset-window# and the live reset#",
    "account_erasures": "kept: the id and three dates",
    "user_inboxes": "their address",
    "bank_notifications": "their emails and the model's accounting",
    "financial": "their partition, but for the marker",
    "merchants": "their partition, but for the marker",
    "alert_channels": "their partition but for the marker, CHAT#, LINK#, RECIPIENTS",
    "throttle": "nothing: every counter expires on its own",
}

type Item = dict[str, AttributeValueTypeDef]
# Every row of every table, under its key.
type Rows = dict[str, dict[str, Item]]


@dataclasses.dataclass(frozen=True, slots=True, kw_only=True)
class Member:
    """One person, and everything they could be recognised by."""

    email: str
    user_id: str
    token: str
    address: str
    chat_id: int | None = None

    @property
    def headers(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self.token}"}

    @property
    def traces(self) -> tuple[str, ...]:
        """What would give them away in any row, however it is written."""
        found = [self.email, self.user_id, uuid.UUID(self.user_id).hex]

        return (*found, str(self.chat_id)) if self.chat_id is not None else (*found,)


@dataclasses.dataclass(frozen=True, slots=True, kw_only=True)
class World:
    api: TestClient
    # Everything, who has used every feature there is.
    ana: Member
    # The same, and stays.
    bruno: Member
    # Just registered: nothing but an account and an address.
    carla: Member
    # Asked to connect Telegram and never opened the link.
    dario: Member
    # The bodies each queue carried while all of the above was built.
    messages: dict[str, list[str]]
    rows: Rows


# ----------------------------------------------------------------------
# Building it once, and putting it back before every test
# ----------------------------------------------------------------------


def _forget_everything_cached() -> None:
    """Every client, setting and worker built so far belongs to other tests."""
    for name, module in list(sys.modules.items()):
        if not name.startswith("personal_finance"):
            continue

        for value in list(vars(module).values()):
            clear = getattr(value, "cache_clear", None)

            if callable(clear):
                clear()


@pytest.fixture(scope="module")
def built() -> Iterator[World]:
    environment = {
        "ENVIRONMENT": "local",
        "AWS_ACCESS_KEY_ID": "testing",
        "AWS_SECRET_ACCESS_KEY": "testing",
        "AWS_SESSION_TOKEN": "testing",
        "AWS_REGION": "us-east-1",
        "AWS_DEFAULT_REGION": "us-east-1",
        "INGESTION_EVENT_BUS_NAME": "finflow",
        "INGESTION_INGEST_MAILBOX_ADDRESS": MAILBOX,
        # Nothing here may reach a real mailbox, bot or model.
        "INGESTION_INGEST_MAILBOX_APP_PASSWORD": "",
        "IDENTITY_MAIL_FROM_ADDRESS": "",
        "IDENTITY_MAIL_APP_PASSWORD": "",
        "IDENTITY_JWT_SECRET": "a-secret-long-enough-for-the-tests-0123456789",
        "IDENTITY_ACCESS_TOKEN_TTL_MINUTES": "1440",
        "ALERTS_TELEGRAM_BOT_TOKEN": "",
        "ALERTS_TELEGRAM_BOT_USERNAME": "finflow_test_bot",
        "ALERTS_TELEGRAM_WEBHOOK_SECRET": WEBHOOK_SECRET,
        "LLM_API_KEY": "",
    }

    with pytest.MonkeyPatch.context() as patch, mock_aws():
        for name, value in environment.items():
            patch.setenv(name, value)

        for name in ("AWS_ENDPOINT_URL", "AWS_PROFILE"):
            patch.delenv(name, raising=False)

        # Only what is above, whatever this machine is configured with.
        for value in vars(settings_module).values():
            if isinstance(value, type) and issubclass(value, BaseSettings):
                patch.setitem(value.model_config, "env_file", None)

        # The pace is for a shared table; nobody shares this one.
        patch.setitem(
            cast("dict[str, object]", PacedRowDeleter.__init__.__kwdefaults__),
            "sleep",
            _do_not_wait,
        )
        _forget_everything_cached()
        resources = provision()

        for name, value in {
            "INGESTION_PARSE_QUEUE_URL": resources.queue_url,
            "INGESTION_INTEGRATION_EVENTS_QUEUE_URL": (
                resources.integration_events_queue_url
            ),
            "MERCHANT_EVENTS_QUEUE_URL": resources.merchant_events_queue_url,
            "FINANCIAL_EVENTS_QUEUE_URL": resources.financial_events_queue_url,
            "ALERTS_EVENTS_QUEUE_URL": resources.alerts_events_queue_url,
        }.items():
            patch.setenv(name, value)

        _forget_everything_cached()

        yield _build_world()

    _forget_everything_cached()


@pytest.fixture
def world(built: World) -> World:
    """The same world for every test, whatever the one before did to it."""
    _restore(built.rows)

    return built


def _do_not_wait(_seconds: float) -> None:
    return None


def _build_world() -> World:
    api = TestClient(create_app(expose_local_only_routes=False))
    messages: dict[str, list[str]] = {}
    ana = _use_everything(
        api, _register(api, "ana@example.com"), chat_id=111000111, messages=messages
    )
    bruno = _use_everything(
        api, _register(api, "bruno@example.com"), chat_id=222000222, messages=messages
    )
    carla = _register(api, "carla@example.com")
    dario = _register(api, "dario@example.com")
    _ask_for_a_telegram_link(api, dario)
    weekly_summary_handler.handler({}, None)
    bill_reminders_handler.handler({}, None)

    return World(
        api=api,
        ana=ana,
        bruno=bruno,
        carla=carla,
        dario=dario,
        messages=messages,
        rows=_every_row(),
    )


def _register(api: TestClient, email: str) -> Member:
    created = api.post(
        "/identity/register",
        json={
            "email": email,
            "password": PASSWORD,
            "verification_token": issue_registration_ticket(email),
            "allowed_domains": [BANK_DOMAIN],
        },
    )
    assert created.status_code == 201, created.text
    token = str(created.json()["access_token"])
    inbox = api.get("/identity/inbox", headers={"Authorization": f"Bearer {token}"})

    return Member(
        email=email,
        user_id=str(created.json()["user_id"]),
        token=token,
        address=str(inbox.json()["address"]),
    )


def _call(
    api: TestClient,
    member: Member,
    method: str,
    path: str,
    body: object = None,
) -> dict[str, object]:
    response = api.request(method, path, json=body, headers=member.headers)
    assert response.status_code < 300, f"{method} {path}: {response.text}"

    return cast(
        "dict[str, object]",
        response.json() if response.content else {},
    )


def _ask_for_a_telegram_link(api: TestClient, member: Member) -> str:
    link = str(_call(api, member, "POST", "/alerts/channels", {})["link_url"])

    return link.rsplit("start=", 1)[1]


def _open_the_telegram_link(api: TestClient, token: str, *, chat_id: int) -> None:
    answer = api.post(
        "/alerts/telegram/webhook",
        headers={"X-Telegram-Bot-Api-Secret-Token": WEBHOOK_SECRET},
        json={
            "update_id": 1,
            "message": {
                "message_id": 1,
                "date": 0,
                "chat": {"id": chat_id, "type": "private"},
                "from": {"id": chat_id, "is_bot": False, "first_name": "Someone"},
                "text": f"/start {token}",
            },
        },
    )
    assert answer.status_code == 200, answer.text


def _use_everything(
    api: TestClient,
    member: Member,
    *,
    chat_id: int,
    messages: dict[str, list[str]],
) -> Member:
    """One person's year, in a few seconds: every kind of row there is."""
    member = dataclasses.replace(member, chat_id=chat_id)
    _open_the_telegram_link(
        api,
        _ask_for_a_telegram_link(api, member),
        chat_id=chat_id,
    )
    # A second link, still waiting to be opened.
    _ask_for_a_telegram_link(api, member)

    card = _call(
        api,
        member,
        "POST",
        "/financial/accounts",
        {
            "name": "Tarjeta",
            "kind": "credit_card",
            "currency": "COP",
            "bank": "Bancolombia",
            "instrument_kind": "credit_card",
            "last_four": "1234",
        },
    )
    savings = _call(
        api,
        member,
        "POST",
        "/financial/accounts",
        {
            "name": "Ahorros",
            "kind": "savings",
            "currency": "COP",
            "opening_balance": "5000000",
            "bank": "Bancolombia",
            "instrument_kind": "account",
            "last_four": "5261",
        },
    )

    today = dt.datetime.now(dt.UTC)

    for index in range(2):
        _receive(
            member,
            message_id=f"<{index}-{member.email}>",
            body=(
                f"Bancolombia: Compraste $4{index}.000 en TIENDA NUMERO {index} con "
                f"tu T.Cred *1234, el {today:%d/%m/%Y} a las 10:1{index}"
            ),
        )

    # A movement between two of their own accounts, in one email.
    _receive(
        member,
        message_id=f"<transfer-{member.email}>",
        body=(
            "Bancolombia: Pagaste $100.000 en la tarjeta de credito *1234 "
            f"desde la cuenta *5261, el {today:%d/%m/%Y} 16:30"
        ),
    )
    _work_through_the_queues(messages)
    assert any(
        '"TransferExtracted"' in body and member.user_id in body
        for body in messages["financial-events"]
    )

    _call(
        api,
        member,
        "POST",
        "/financial/transactions",
        {
            "direction": "outgoing",
            "amount": "89900",
            "currency": "COP",
            "counterparty": "NETFLIX",
            "occurred_at": int(today.timestamp()),
            "account_id": card["id"],
        },
    )
    _call(
        api,
        member,
        "POST",
        "/financial/transactions/transfer",
        {
            "account_id": savings["id"],
            "counterpart_account_id": card["id"],
            "role": "source",
            "amount": "50000",
            "occurred_at": int(today.timestamp()),
        },
    )
    tomorrow = (today - dt.timedelta(hours=5) + dt.timedelta(days=1)).date()
    _call(
        api,
        member,
        "POST",
        "/financial/bills",
        {
            "name": "Gimnasio",
            "amount": "90000",
            "currency": "COP",
            "cadence": "monthly",
            "starts_on": tomorrow.isoformat(),
            "direction": "outgoing",
            "account_id": savings["id"],
        },
    )
    _call(
        api,
        member,
        "POST",
        "/financial/budgets",
        {"name": "Todo el mes", "limit": "900000", "categories": []},
    )
    _call(api, member, "PUT", "/financial/plan", {"expected_income": "4500000"})
    _call(api, member, "POST", "/merchants/categories", {"label": "Mascotas"})

    # Half-finished business with the credentials: a code and a reset link
    # asked for and never used.
    for path in ("/identity/verification/request", "/identity/password/forgot"):
        assert api.post(path, json={"email": member.email}).status_code == 202

    # What the model writes about a person, under keys no index sees.
    for key in (
        standing_key(UserId.from_string(member.user_id)),
        usage_key(
            user_id=UserId.from_string(member.user_id),
            day=(today - dt.timedelta(days=3)).date(),
        ),
    ):
        get_dynamodb_client().put_item(
            TableName="bank_notifications",
            Item={"pk": {"S": key}, "strikes": {"L": []}},
        )

    _work_through_the_queues(messages)

    return member


def _receive(member: Member, *, message_id: str, body: str) -> ReceiveOutcome:
    """What the ingest worker does with an email it has just read."""
    return (
        get_intake_use_case()
        .execute(
            ReceiveBankNotificationCommand(
                recipient=EmailAddress(member.address),
                message_id=EmailMessageId(message_id),
                sender=EmailAddress(f"alertas@{BANK_DOMAIN}"),
                subject="Notificación de compra",
                raw_content=body,
                received_at=PosixTime.now(),
            ),
        )
        .outcome
    )


HANDLERS: dict[str, Callable[[SQSEvent, object], object]] = {
    "parse-notifications": parse_handler.handler,
    "merchant-events": merchant_handler.handler,
    "financial-events": financial_handler.handler,
    "alerts-events": alerts_handler.handler,
}


def _take_messages(queue: str) -> list[str]:
    sqs = get_sqs_client()
    url = sqs.get_queue_url(QueueName=queue)["QueueUrl"]
    bodies: list[str] = []

    # moto honours the delay on the alerts queue; a test does not have to.
    sqs.set_queue_attributes(QueueUrl=url, Attributes={"DelaySeconds": "0"})

    while found := sqs.receive_message(
        QueueUrl=url,
        MaxNumberOfMessages=10,
        WaitTimeSeconds=0,
    ).get("Messages"):
        for message in found:
            assert "Body" in message
            assert "ReceiptHandle" in message
            bodies.append(message["Body"])
            sqs.delete_message(QueueUrl=url, ReceiptHandle=message["ReceiptHandle"])

    return bodies


def _deliver(queue: str, bodies: list[str]) -> None:
    event = {
        "Records": [
            {"messageId": f"{index}", "body": body} for index, body in enumerate(bodies)
        ],
    }
    failures = HANDLERS[queue](cast("SQSEvent", event), None)
    assert failures == {"batchItemFailures": []}, f"{queue} asked for a retry"


def _work_through_the_queues(messages: dict[str, list[str]]) -> None:
    """Deliver what is queued, in the order it is produced, and keep a copy."""
    for queue in HANDLERS:
        bodies = _take_messages(queue)
        messages.setdefault(queue, []).extend(bodies)
        _deliver(queue, bodies)


# ----------------------------------------------------------------------
# Reading, comparing and restoring whole tables
# ----------------------------------------------------------------------


def _key_names(table: str) -> list[str]:
    described = get_dynamodb_client().describe_table(TableName=table)["Table"]

    return [part["AttributeName"] for part in described.get("KeySchema", [])]


def _every_row() -> Rows:
    dynamodb = get_dynamodb_client()
    tables = dynamodb.list_tables()["TableNames"]
    rows: Rows = {}

    for table in tables:
        names = _key_names(table)
        pages = dynamodb.get_paginator("scan").paginate(TableName=table)
        rows[table] = {
            json.dumps([item[name] for name in names]): item
            for page in pages
            for item in page["Items"]
        }

    return rows


def _restore(wanted: Rows) -> None:
    dynamodb = get_dynamodb_client()

    for table, present in _every_row().items():
        names = _key_names(table)

        for key, item in present.items():
            if wanted[table].get(key) != item:
                dynamodb.delete_item(
                    TableName=table,
                    Key={name: item[name] for name in names},
                )

        for key, item in wanted[table].items():
            if present.get(key) != item:
                dynamodb.put_item(TableName=table, Item=item)


def _about(rows: Rows, *members: Member) -> set[tuple[str, str]]:
    """Every row that mentions one of these people, wherever it is."""
    traces = [trace for member in members for trace in member.traces]

    return {
        (table, key)
        for table, items in rows.items()
        for key, item in items.items()
        if any(trace in json.dumps(item, default=str) for trace in traces)
    }


def _keepsakes(member: Member) -> set[tuple[str, str]]:
    """All that may remain of somebody: three markers and the record."""
    marker = json.dumps([{"S": member.user_id}, {"S": "ERASED"}])

    return {
        ("account_erasures", json.dumps([{"S": member.user_id}])),
        ("financial", marker),
        ("merchants", marker),
        (
            "alert_channels",
            json.dumps([{"S": f"USER#{member.user_id}"}, {"S": "ERASED"}]),
        ),
    }


def _assert_gone(world: World, *gone: Member) -> None:
    """Only the declared rows remain of them, and everybody else is intact."""
    before, after = world.rows, _every_row()
    leftovers = _about(after, *gone)
    kept = {row for member in gone for row in _keepsakes(member)}

    assert leftovers == kept
    assert set(after["account_erasures"][_record_key(gone[0])]) == {
        "user_id",
        "requested_at",
        "first_pass_at",
        "finished_at",
    }

    for table, key in kept - {("account_erasures", _record_key(m)) for m in gone}:
        # Two key attributes and a date: a marker says who, and nothing else.
        assert set(after[table][key]) == {*_key_names(table), "erased_at"}

    theirs = _about(before, *gone)

    for table, items in before.items():
        others = {
            key: item for key, item in items.items() if (table, key) not in theirs
        }
        remaining = {
            key: item for key, item in after[table].items() if (table, key) not in kept
        }

        if table == "throttle":
            continue

        assert remaining == others, f"{table} changed"


def _record_key(member: Member) -> str:
    return json.dumps([{"S": member.user_id}])


def _ask_for_deletion(world: World, member: Member, password: str = PASSWORD) -> int:
    return world.api.post(
        "/identity/me/deletion",
        json={"password": password},
        headers=member.headers,
    ).status_code


def _erase_completely() -> None:
    account_erasures_handler.handler({}, None)
    run_account_erasures.run(ahead=ELEVEN_MINUTES)


def _is_finished(member: Member) -> bool:
    record = _every_row()["account_erasures"][_record_key(member)]

    return "finished_at" in record


# ----------------------------------------------------------------------
# What goes and what stays
# ----------------------------------------------------------------------


def test_every_provisioned_table_says_how_it_is_erased(world: World) -> None:
    assert set(world.rows) == set(HOW_EACH_TABLE_IS_ERASED), (
        "a table was added or removed: decide what deleting an account does "
        "with it, make it do it, and declare it here"
    )


def test_the_world_has_something_to_delete_in_every_table(world: World) -> None:
    """Without this, a deletion that forgot a table could still pass."""
    touched = {table for table, _ in _about(world.rows, world.ana)}

    assert touched == set(HOW_EACH_TABLE_IS_ERASED) - {"account_erasures", "throttle"}

    kinds = {
        (table, json.loads(key)[-1]["S"].split("#")[0])
        for table, key in _about(world.rows, world.ana)
        if table in {"financial", "merchants", "alert_channels"}
    }
    in_alerts = {kind for table, kind in kinds if table == "alert_channels"}

    assert {"ACCOUNT", "FINGERPRINT", "MOVEMENT", "BILL", "BUDGET", "PLAN"} <= {
        kind for table, kind in kinds if table == "financial"
    }
    assert {"MERCHANT", "ALIAS", "ROOT", "CATEGORY", "CATNAME", "EVENT"} <= {
        kind for table, kind in kinds if table == "merchants"
    }
    assert {"CHANNEL", "EVENT", "INBOX"} <= in_alerts


def test_somebody_who_used_everything_leaves_nothing_behind(world: World) -> None:
    assert _ask_for_deletion(world, world.ana) == 202

    _erase_completely()

    assert _is_finished(world.ana)
    _assert_gone(world, world.ana)


@pytest.mark.parametrize("profile", ["bruno", "carla", "dario"])
def test_every_kind_of_person_can_leave(world: World, profile: str) -> None:
    """The other heavy user, somebody who only registered, and somebody with
    a Telegram link they never opened."""
    member = cast("Member", getattr(world, profile))
    _ask_for_deletion(world, member)

    _erase_completely()

    _assert_gone(world, member)


def test_two_people_can_leave_in_the_same_sweep(world: World) -> None:
    for member in (world.ana, world.dario):
        _ask_for_deletion(world, member)

    _erase_completely()

    _assert_gone(world, world.ana, world.dario)


def test_a_sweep_with_nobody_leaving_touches_nothing(world: World) -> None:
    _erase_completely()

    assert _every_row() == world.rows


# ----------------------------------------------------------------------
# The account, from the moment it is asked for
# ----------------------------------------------------------------------


def test_the_wrong_password_deletes_nothing(world: World) -> None:
    assert _ask_for_deletion(world, world.ana, password="no era esta") == 403

    after = _every_row()

    assert {k: v for k, v in after.items() if k != "throttle"} == {
        k: v for k, v in world.rows.items() if k != "throttle"
    }
    assert world.api.get("/identity/me", headers=world.ana.headers).status_code == 200


def test_guessing_the_password_here_runs_out_like_when_changing_it(
    world: World,
) -> None:
    answers = [
        _ask_for_deletion(world, world.ana, password=f"intento {n}") for n in range(12)
    ]

    assert answers[0] == 403
    assert answers[-1] == 429
    # One door for both: no second set of attempts by going to the other.
    assert (
        world.api.post(
            "/identity/password/change",
            json={"current_password": "otro", "new_password": "otra frase bien larga"},
            headers=world.ana.headers,
        ).status_code
        == 429
    )
    # And it is only hers.
    assert _ask_for_deletion(world, world.bruno) == 202


def test_a_closed_account_opens_no_door(world: World) -> None:
    api, ana = world.api, world.ana
    _ask_for_deletion(world, ana)

    for path in ("/identity/me", "/financial/accounts", "/merchants", "/alerts/inbox"):
        assert api.get(path, headers=ana.headers).status_code == 401
    # Asking twice is answered like any other request without a session.
    assert _ask_for_deletion(world, ana) == 401
    assert (
        api.post(
            "/identity/login",
            json={"email": ana.email, "password": PASSWORD},
        ).status_code
        == 401
    )
    # The address stays taken until the last step.
    assert _try_to_register(api, ana.email) == 409


def test_the_address_is_free_afterwards_and_the_new_account_is_left_alone(
    world: World,
) -> None:
    _ask_for_deletion(world, world.ana)
    _erase_completely()

    again = _register(world.api, world.ana.email)

    assert again.user_id != world.ana.user_id
    before = _every_row()

    # Even if somebody has the old deletion repeated later.
    repeat_account_erasures.run()
    _erase_completely()

    after = _every_row()

    assert _about(after, again) == _about(before, again)
    assert (
        world.api.get("/identity/me", headers=again.headers).json()["email"]
        == again.email
    )


def _try_to_register(api: TestClient, email: str) -> int:
    return api.post(
        "/identity/register",
        json={
            "email": email,
            "password": PASSWORD,
            "verification_token": issue_registration_ticket(email),
        },
    ).status_code


# ----------------------------------------------------------------------
# The two passes
# ----------------------------------------------------------------------


def test_the_second_pass_waits_and_the_account_outlives_the_first(
    world: World,
) -> None:
    _ask_for_deletion(world, world.ana)

    first = run_account_erasures.run()
    too_soon = run_account_erasures.run(ahead=dt.timedelta(minutes=9))

    assert (first.finished, too_soon.waiting) == (0, 1)
    assert json.dumps([{"S": world.ana.email}]) in _every_row()["users"]
    assert run_account_erasures.run(ahead=ELEVEN_MINUTES).finished == 1


def test_what_was_being_written_during_the_first_pass_goes_in_the_second(
    world: World,
) -> None:
    """A worker that had already asked "is this person erased?" when the marker
    was written finishes its work after the first pass has been by."""
    _ask_for_deletion(world, world.ana)
    run_account_erasures.run()
    late = [
        ("financial", {"user_id": world.ana.user_id, "entity_id": "MOVEMENT#late"}),
        ("merchants", {"user_id": world.ana.user_id, "entity_id": "MERCHANT#late"}),
        (
            "alert_channels",
            {"alert_key": f"USER#{world.ana.user_id}", "record_id": "INBOX#late"},
        ),
        (
            "alert_channels",
            {"alert_key": "RECIPIENTS", "record_id": f"USER#{world.ana.user_id}"},
        ),
    ]

    for table, row in late:
        get_dynamodb_client().put_item(
            TableName=table,
            Item={name: {"S": value} for name, value in row.items()},
        )

    run_account_erasures.run(ahead=ELEVEN_MINUTES)

    _assert_gone(world, world.ana)


# ----------------------------------------------------------------------
# Nothing brings anybody back
# ----------------------------------------------------------------------


@pytest.mark.parametrize("moment", ["just_asked", "between_passes", "finished"])
def test_old_messages_and_new_mail_revive_nobody(world: World, moment: str) -> None:
    """Every message the queues ever carried, delivered again at each stage —
    hers and everybody else's, as a redelivery really arrives."""
    _ask_for_deletion(world, world.ana)

    if moment != "just_asked":
        run_account_erasures.run()

    if moment == "finished":
        run_account_erasures.run(ahead=ELEVEN_MINUTES)

    for queue, bodies in world.messages.items():
        assert any(world.ana.user_id in body for body in bodies), queue
        _deliver(queue, bodies)

    outcome = _receive(world.ana, message_id="<new>", body="Bancolombia: Compraste")

    if moment != "just_asked":
        assert outcome is ReceiveOutcome.UNKNOWN_RECIPIENT

    # Whatever those deliveries queued in turn.
    _work_through_the_queues({})
    _work_through_the_queues({})
    weekly_summary_handler.handler({}, None)
    bill_reminders_handler.handler({}, None)

    if moment == "finished":
        # Already over: this has to hold without another pass.
        assert _about(_every_row(), world.ana) == _keepsakes(world.ana)

        return

    _erase_completely()
    run_account_erasures.run(ahead=2 * ELEVEN_MINUTES)
    assert _is_finished(world.ana)
    assert _about(_every_row(), world.ana) == _keepsakes(world.ana)


def test_a_telegram_link_opened_too_late_connects_nothing(world: World) -> None:
    token = _ask_for_a_telegram_link(world.api, world.carla)
    _ask_for_deletion(world, world.carla)
    run_account_erasures.run()

    _open_the_telegram_link(world.api, token, chat_id=333000333)

    left = dataclasses.replace(world.carla, chat_id=333000333)
    assert not any("CHAT#" in key for _, key in _about(_every_row(), left))
    run_account_erasures.run(ahead=ELEVEN_MINUTES)
    assert _about(_every_row(), left) == _keepsakes(left)


def test_a_link_written_after_its_owner_was_marked_still_connects_nothing(
    world: World,
) -> None:
    """The request that made it was already past the session check."""
    token = _ask_for_a_telegram_link(world.api, world.carla)
    late = _every_row()["alert_channels"]
    _ask_for_deletion(world, world.carla)
    run_account_erasures.run()
    marked = _every_row()
    channels = {**late, **marked["alert_channels"]}
    _restore({**marked, "alert_channels": channels})

    _open_the_telegram_link(world.api, token, chat_id=333000333)

    assert len(channels) > len(marked["alert_channels"])
    assert not any("333000333" in key for key in _every_row()["alert_channels"])


# ----------------------------------------------------------------------
# Cut short, anywhere
# ----------------------------------------------------------------------


class Killed(BaseException):
    """What running out of time looks like from inside: no `except` sees it."""


WRITES = {"PutItem", "UpdateItem", "DeleteItem", "BatchWriteItem", "TransactWriteItems"}


@contextlib.contextmanager
def _cut_after(
    writes: int,
    *,
    error: type[BaseException],
    lost_answer: bool,
) -> Generator[list[str]]:
    """Let some writes through, and then nothing. With `lost_answer` the write
    it stops at does happen, and whoever asked for it never hears."""
    done: list[str] = []

    def stop(model: object, **_: object) -> None:
        name = str(getattr(model, "name", ""))

        if name not in WRITES:
            return

        if len(done) >= writes:
            raise error(f"cut at write {writes}: {name}")

        done.append(name)

    events = get_dynamodb_client().meta.events
    moment = "after-call.dynamodb" if lost_answer else "before-call.dynamodb"
    events.register(moment, stop)

    try:
        yield done
    finally:
        events.unregister(moment, stop)


@pytest.mark.parametrize(
    ("error", "lost_answer"),
    [(Killed, False), (RuntimeError, True)],
)
def test_stopping_after_any_write_and_going_on_ends_the_same(
    world: World,
    error: type[BaseException],
    lost_answer: bool,
) -> None:
    """Both passes, stopped once at every single write they make.

    The process dying and one write failing are different roads: the second
    goes on with the other contexts and reports at the end.
    """
    _ask_for_deletion(world, world.ana)
    asked = _every_row()

    for pass_number, ahead in enumerate((dt.timedelta(0), ELEVEN_MINUTES)):
        with _cut_after(10_000, error=error, lost_answer=False) as done:
            _run_until(pass_number, ahead)

        for writes in range(len(done)):
            _restore(asked)

            with (
                pytest.raises((error, ErasureIncompleteError)),
                _cut_after(writes, error=error, lost_answer=lost_answer),
            ):
                _run_until(pass_number, ahead)

            _finish()
            _assert_gone(world, world.ana)

        _restore(asked)


def _run_until(pass_number: int, ahead: dt.timedelta) -> None:
    if pass_number == 1 and not _first_pass_done():
        run_account_erasures.run()

    run_account_erasures.run(ahead=ahead)


def _first_pass_done() -> bool:
    return any(
        "first_pass_at" in record
        for record in _every_row()["account_erasures"].values()
    )


def _finish() -> None:
    """As many sweeps as it takes, each one after the wait is over."""
    for sweep in range(4):
        run = run_account_erasures.run(ahead=sweep * ELEVEN_MINUTES)

        if not run.pending:
            return


def test_running_out_of_time_leaves_the_rest_for_the_next_run(world: World) -> None:
    """No time at all: every context still closes its door to new data."""
    _ask_for_deletion(world, world.ana)
    sweep = run_account_erasures.build_sweep_use_case()

    sweep.execute(deadline=PosixTime.from_epoch_seconds(0))

    rows = _every_row()
    assert _about(rows, world.ana) >= _keepsakes(world.ana)
    assert not _first_pass_done()
    # The movements are still there: nothing was half deleted in a hurry.
    assert any("MOVEMENT#" in key for key in rows["financial"])

    _erase_completely()
    _assert_gone(world, world.ana)


def test_one_context_failing_does_not_stop_the_others_and_is_heard(
    world: World,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _ask_for_deletion(world, world.ana)
    _ask_for_deletion(world, world.carla)
    monkeypatch.setenv("MERCHANT_MERCHANTS_TABLE", "a-table-that-is-not-there")
    _forget_everything_cached()

    # Raising is what puts it on the metric the alarm watches.
    with pytest.raises(ErasureIncompleteError):
        account_erasures_handler.handler({}, None)

    rows = _every_row()
    left = {table for table, _ in _about(rows, world.ana) - _keepsakes(world.ana)}
    assert left == {"merchants", "users", "credential_challenges"}
    assert not _first_pass_done()

    monkeypatch.undo()
    _forget_everything_cached()
    _erase_completely()
    _assert_gone(world, world.ana, world.carla)


# ----------------------------------------------------------------------
# After restoring a backup
# ----------------------------------------------------------------------


@pytest.mark.parametrize("table", ["users", "financial", "merchants", "alert_channels"])
def test_a_restored_table_is_emptied_again_of_who_had_left(
    world: World,
    table: str,
) -> None:
    """One table comes back from before the deletion was even asked for."""
    _ask_for_deletion(world, world.ana)
    _erase_completely()
    _restore({**_every_row(), table: world.rows[table]})

    assert repeat_account_erasures.run() == 1

    # Restored from before it was closed, so it would have let her in.
    assert (
        world.api.post(
            "/identity/login",
            json={"email": world.ana.email, "password": PASSWORD},
        ).status_code
        == 401
    )
    _erase_completely()
    _assert_gone(world, world.ana)


def test_repeating_with_nothing_restored_deletes_nothing(world: World) -> None:
    _ask_for_deletion(world, world.ana)
    _erase_completely()
    before = _every_row()

    repeat_account_erasures.run()
    _erase_completely()

    after = _every_row()
    assert {k: v for k, v in after.items() if k != "account_erasures"} == {
        k: v for k, v in before.items() if k != "account_erasures"
    }


# ----------------------------------------------------------------------
# At size
# ----------------------------------------------------------------------


def test_hundreds_of_rows_go_and_the_neighbours_stay(world: World) -> None:
    """More than one page and many batches, with somebody else's rows on both
    sides of hers in the same table."""
    dynamodb = get_dynamodb_client()

    for member in (world.ana, world.bruno):
        for index in range(250):
            dynamodb.put_item(
                TableName="financial",
                Item={
                    "user_id": {"S": member.user_id},
                    "entity_id": {"S": f"MOVEMENT#old-{index:04}"},
                },
            )

    grown = dataclasses.replace(world, rows=_every_row())
    _ask_for_deletion(world, world.ana)
    _erase_completely()

    _assert_gone(grown, world.ana)
