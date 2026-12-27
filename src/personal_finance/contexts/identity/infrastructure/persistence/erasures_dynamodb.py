"""Who asked for their account to be deleted, one small row each.

    <user id>   requested_at, first_pass_at, finished_at

Never an email, not even while it is pending. A finished row stays: after a
backup is restored, this table is the list of who has to be erased again.

Listing scans the table, which everywhere else here would be a mistake. This
one holds a row per person who ever left, and reading all of it is the
question being asked.
"""

from __future__ import annotations

from collections.abc import Sequence
from typing import TYPE_CHECKING

from personal_finance.contexts.identity.domain.entities import User
from personal_finance.contexts.identity.domain.erasure import (
    AccountErasure,
    ErasureStage,
)
from personal_finance.contexts.identity.infrastructure.persistence.dynamodb import (
    close_account_update,
    refused_by_condition,
)
from personal_finance.shared.domain.value_objects import PosixTime, UserId


if TYPE_CHECKING:
    from mypy_boto3_dynamodb.client import DynamoDBClient
    from mypy_boto3_dynamodb.type_defs import AttributeValueTypeDef


PARTITION_KEY = "user_id"


class CorruptErasureItemError(Exception):
    """Raised when a stored erasure does not match the expected shape."""


def to_item(erasure: AccountErasure) -> dict[str, AttributeValueTypeDef]:
    item: dict[str, AttributeValueTypeDef] = {
        PARTITION_KEY: {"S": str(erasure.user_id.value)},
        "requested_at": {"N": str(erasure.requested_at.as_epoch_seconds())},
    }

    if erasure.first_pass_at is not None:
        item["first_pass_at"] = {"N": str(erasure.first_pass_at.as_epoch_seconds())}

    if erasure.finished_at is not None:
        item["finished_at"] = {"N": str(erasure.finished_at.as_epoch_seconds())}

    return item


def to_entity(item: dict[str, AttributeValueTypeDef]) -> AccountErasure:
    user_id = item.get(PARTITION_KEY, {}).get("S")
    requested_at = _moment(item, "requested_at")

    if user_id is None or requested_at is None:
        raise CorruptErasureItemError("Stored erasure is missing its id or its date")

    return AccountErasure(
        user_id=UserId.from_string(user_id),
        requested_at=requested_at,
        first_pass_at=_moment(item, "first_pass_at"),
        finished_at=_moment(item, "finished_at"),
    )


def _moment(item: dict[str, AttributeValueTypeDef], key: str) -> PosixTime | None:
    raw = item.get(key, {}).get("N")

    return PosixTime.from_epoch_seconds(int(raw)) if raw is not None else None


class DynamoDBAccountErasureRepository:
    def __init__(
        self,
        *,
        client: DynamoDBClient,
        table_name: str,
        users_table: str,
    ) -> None:
        self._client = client
        self._table_name = table_name
        self._users_table = users_table

    def open(self, *, user: User, erasure: AccountErasure) -> bool:
        try:
            self._client.transact_write_items(
                TransactItems=[
                    close_account_update(user, table_name=self._users_table),
                    {
                        "Put": {
                            "TableName": self._table_name,
                            "Item": to_item(erasure),
                            "ConditionExpression": (
                                f"attribute_not_exists({PARTITION_KEY})"
                            ),
                        },
                    },
                ],
            )
        except self._client.exceptions.TransactionCanceledException as error:
            if refused_by_condition(error):
                return False

            # A throttle or a conflict: nothing was written, and saying the
            # account is gone would be a lie.
            raise

        return True

    def list_unfinished(self) -> Sequence[AccountErasure]:
        return [
            erasure
            for erasure in self._everyone()
            if erasure.stage is not ErasureStage.FINISHED
        ]

    def list_finished(self) -> Sequence[AccountErasure]:
        return [
            erasure
            for erasure in self._everyone()
            if erasure.stage is ErasureStage.FINISHED
        ]

    def save(self, erasure: AccountErasure) -> None:
        self._client.put_item(TableName=self._table_name, Item=to_item(erasure))

    def _everyone(self) -> list[AccountErasure]:
        pages = self._client.get_paginator("scan").paginate(
            TableName=self._table_name,
            ConsistentRead=True,
        )

        return sorted(
            (to_entity(item) for page in pages for item in page["Items"]),
            key=lambda erasure: erasure.requested_at.as_epoch_seconds(),
        )
