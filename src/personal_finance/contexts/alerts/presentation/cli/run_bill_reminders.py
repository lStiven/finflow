"""Tell everybody what is charged tomorrow, once.

just bill-reminders            # what is charged tomorrow
just bill-reminders 2026-12-30 # as if today were that day

In the cloud the same thing runs from `bill_reminders_handler` every morning.
Running it twice for the same day sends nothing twice.
"""

from __future__ import annotations

import argparse
import datetime as dt
from zoneinfo import ZoneInfo

from personal_finance.contexts.alerts.application.bill_reminders import (
    ReminderRun,
    RemindersIncompleteError,
    SendBillRemindersUseCase,
)
from personal_finance.contexts.alerts.infrastructure.financial.adapters import (
    build_upcoming_charges,
)
from personal_finance.contexts.alerts.infrastructure.persistence.dynamodb import (
    DynamoDBAlertChannelRepository,
    DynamoDBDeliveryLog,
)
from personal_finance.contexts.alerts.infrastructure.persistence.erasure import (
    DynamoDBErasedUsers,
)
from personal_finance.contexts.alerts.infrastructure.persistence.inbox import (
    DynamoDBInbox,
    DynamoDBRecipients,
)
from personal_finance.contexts.alerts.presentation.http.dependencies import (
    build_reminder_sender,
)
from personal_finance.shared.infrastructure.aws.session import get_dynamodb_client
from personal_finance.shared.infrastructure.config.settings import get_alerts_settings
from personal_finance.shared.infrastructure.observability.logging_config import (
    configure_logging,
)


def build_reminders_use_case() -> SendBillRemindersUseCase:
    settings = get_alerts_settings()
    dynamodb = get_dynamodb_client()
    table_name = settings.channels_table

    return SendBillRemindersUseCase(
        recipients=DynamoDBRecipients(client=dynamodb, table_name=table_name),
        charges=build_upcoming_charges(timezone=settings.display_timezone),
        channels=DynamoDBAlertChannelRepository(client=dynamodb, table_name=table_name),
        deliveries=DynamoDBDeliveryLog(client=dynamodb, table_name=table_name),
        sender=build_reminder_sender(),
        inbox=DynamoDBInbox(client=dynamodb, table_name=table_name),
        erased=DynamoDBErasedUsers(client=dynamodb, table_name=table_name),
    )


def run(today: dt.date | None = None) -> ReminderRun:
    zone = ZoneInfo(get_alerts_settings().display_timezone)

    return build_reminders_use_case().execute(
        today=today or dt.datetime.now(tz=zone).date(),
    )


def main() -> None:
    configure_logging()
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "today",
        nargs="?",
        type=dt.date.fromisoformat,
        help="Run as if today were this day (YYYY-MM-DD). Default: today.",
    )
    arguments = parser.parse_args()

    try:
        result = run(arguments.today)
    except RemindersIncompleteError as error:
        parser.exit(1, f"{error}\n")

    print(
        f"{result.users} personas, {result.reminders} con cobros mañana, "
        f"{result.delivered} enviados por Telegram, {result.failed} fallidos",
    )


if __name__ == "__main__":
    main()
