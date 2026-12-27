from __future__ import annotations

from typing import TYPE_CHECKING

from personal_finance.contexts.ingestion.infrastructure.persistence.dynamodb import (
    NOTIFICATIONS_BY_USER_INDEX,
    PARTITION_KEY,
    USER_ID_ATTRIBUTE,
)
from personal_finance.contexts.ingestion.infrastructure.persistence.model_standing_dynamodb import (  # noqa: E501
    standing_key,
)
from personal_finance.contexts.ingestion.infrastructure.persistence.model_usage_dynamodb import (  # noqa: E501
    stored_usage_keys,
)
from personal_finance.contexts.ingestion.infrastructure.persistence.user_inbox_dynamodb import (  # noqa: E501
    INBOX_BY_USER_INDEX,
    INBOX_PARTITION_KEY,
    USER_ID_ATTRIBUTE as INBOX_USER_ID_ATTRIBUTE,
)
from personal_finance.shared.domain.value_objects import PosixTime, UserId


if TYPE_CHECKING:
    from personal_finance.shared.infrastructure.aws.paced_deletion import (
        PacedRowDeleter,
    )


class DynamoDBUserData:
    """The address, the emails that came to it, and the model's accounting."""

    def __init__(
        self,
        *,
        rows: PacedRowDeleter,
        notifications_table: str,
        inboxes_table: str,
    ) -> None:
        self._rows = rows
        self._notifications_table = notifications_table
        self._inboxes_table = inboxes_table

    def erase(self, user_id: UserId, *, deadline: PosixTime) -> bool:
        return (
            # First, so mail stops being attributed while the rest goes.
            self._erase_inboxes(user_id, deadline=deadline)
            and self._erase_notifications(user_id, deadline=deadline)
            and self._erase_model_records(user_id, deadline=deadline)
        )

    def _erase_inboxes(self, user_id: UserId, *, deadline: PosixTime) -> bool:
        return self._rows.delete_found(
            {
                "TableName": self._inboxes_table,
                "IndexName": INBOX_BY_USER_INDEX,
                "KeyConditionExpression": f"{INBOX_USER_ID_ATTRIBUTE} = :user_id",
                "ExpressionAttributeValues": {":user_id": {"S": str(user_id.value)}},
            },
            key=(INBOX_PARTITION_KEY,),
            deadline=deadline,
        )

    def _erase_notifications(self, user_id: UserId, *, deadline: PosixTime) -> bool:
        return self._rows.delete_found(
            {
                "TableName": self._notifications_table,
                "IndexName": NOTIFICATIONS_BY_USER_INDEX,
                "KeyConditionExpression": f"{USER_ID_ATTRIBUTE} = :user_id",
                "ExpressionAttributeValues": {":user_id": {"S": str(user_id.value)}},
            },
            key=(PARTITION_KEY,),
            deadline=deadline,
            # One by one: each row carries a whole email, and a delete costs
            # by its size.
            batch_size=1,
        )

    def _erase_model_records(self, user_id: UserId, *, deadline: PosixTime) -> bool:
        """What the by-user index does not see: these rows have no `user_id`."""
        keys = [
            standing_key(user_id),
            *stored_usage_keys(user_id=user_id, now=PosixTime.now()),
        ]

        return self._rows.delete(
            table_name=self._notifications_table,
            keys=[{PARTITION_KEY: {"S": key}} for key in keys],
            deadline=deadline,
        )
