"""Alerts' part in deleting an account, through its published use case."""

from __future__ import annotations

from personal_finance.contexts.alerts.application.erasure import (
    EraseUserDataCommand,
    EraseUserDataUseCase,
)
from personal_finance.contexts.alerts.infrastructure.persistence.dynamodb import (
    DynamoDBAlertChannelRepository,
    DynamoDBChannelLinkRepository,
)
from personal_finance.contexts.alerts.infrastructure.persistence.erasure import (
    DynamoDBErasedUsers,
    DynamoDBUserData,
)
from personal_finance.contexts.alerts.infrastructure.persistence.inbox import (
    DynamoDBRecipients,
)
from personal_finance.contexts.identity.domain.value_objects import Email
from personal_finance.shared.domain.value_objects import PosixTime, UserId
from personal_finance.shared.infrastructure.aws.paced_deletion import PacedRowDeleter
from personal_finance.shared.infrastructure.aws.session import get_dynamodb_client
from personal_finance.shared.infrastructure.config.settings import get_alerts_settings


class AlertsDataEraser:
    context = "alerts"

    def __init__(self, *, use_case: EraseUserDataUseCase) -> None:
        self._use_case = use_case

    def erase(
        self,
        *,
        user_id: UserId,
        email: Email | None,
        deadline: PosixTime,
    ) -> bool:
        return self._use_case.execute(
            EraseUserDataCommand(user_id=user_id, deadline=deadline),
        )


def build_alerts_eraser() -> AlertsDataEraser:
    client = get_dynamodb_client()
    table_name = get_alerts_settings().channels_table

    return AlertsDataEraser(
        use_case=EraseUserDataUseCase(
            erased=DynamoDBErasedUsers(client=client, table_name=table_name),
            recipients=DynamoDBRecipients(client=client, table_name=table_name),
            channels=DynamoDBAlertChannelRepository(
                client=client,
                table_name=table_name,
            ),
            links=DynamoDBChannelLinkRepository(client=client, table_name=table_name),
            data=DynamoDBUserData(
                rows=PacedRowDeleter(client=client),
                table_name=table_name,
            ),
        ),
    )
