"""What is left of somebody who deleted their account: one row saying so.

USER#<user>  ERASED    written once, with no expiry
"""

from __future__ import annotations

from typing import TYPE_CHECKING

from personal_finance.contexts.alerts.infrastructure.persistence.dynamodb import (
    CHANNEL_PREFIX,
    PARTITION_KEY,
    SORT_KEY,
    USER_PREFIX,
)
from personal_finance.shared.domain.value_objects import PosixTime, UserId


if TYPE_CHECKING:
    from mypy_boto3_dynamodb.client import DynamoDBClient
    from mypy_boto3_dynamodb.type_defs import AttributeValueTypeDef

    from personal_finance.shared.infrastructure.aws.paced_deletion import (
        PacedRowDeleter,
        RowKey,
    )


ERASED_KEY = "ERASED"


def _marker_key(user_id: UserId) -> dict[str, AttributeValueTypeDef]:
    return {
        PARTITION_KEY: {"S": f"{USER_PREFIX}{user_id.value}"},
        SORT_KEY: {"S": ERASED_KEY},
    }


class DynamoDBErasedUsers:
    def __init__(self, *, client: DynamoDBClient, table_name: str) -> None:
        self._client = client
        self._table_name = table_name

    def add(self, user_id: UserId, *, now: PosixTime) -> None:
        self._client.update_item(
            TableName=self._table_name,
            Key=_marker_key(user_id),
            UpdateExpression="SET erased_at = if_not_exists(erased_at, :now)",
            ExpressionAttributeValues={":now": {"N": str(now.as_epoch_seconds())}},
        )

    def includes(self, user_id: UserId) -> bool:
        return "Item" in self._client.get_item(
            TableName=self._table_name,
            Key=_marker_key(user_id),
            ConsistentRead=True,
        )


def _is_kept(row: RowKey) -> bool:
    sort_value = row[SORT_KEY].get("S", "")

    return sort_value == ERASED_KEY or sort_value.startswith(CHANNEL_PREFIX)


class DynamoDBUserData:
    """The person's own partition: alerts, delivery marks, and channels.

    Not the channels, though. One could have been bound since the last look,
    and deleting it here would leave its chat reserved with nothing left that
    names it.
    """

    def __init__(self, *, rows: PacedRowDeleter, table_name: str) -> None:
        self._rows = rows
        self._table_name = table_name

    def erase(self, user_id: UserId, *, deadline: PosixTime) -> bool:
        return self._rows.delete_found(
            {
                "TableName": self._table_name,
                "KeyConditionExpression": f"{PARTITION_KEY} = :user",
                "ExpressionAttributeValues": {
                    ":user": {"S": f"{USER_PREFIX}{user_id.value}"},
                },
                "ConsistentRead": True,
            },
            key=(PARTITION_KEY, SORT_KEY),
            keep=_is_kept,
            deadline=deadline,
        )
