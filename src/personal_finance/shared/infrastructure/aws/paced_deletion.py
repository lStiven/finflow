"""Deletes many rows without taking the table away from everybody else.

Every table here is capped at 25 write units a second and that ceiling is
shared by the whole deployment, so emptying one person's rows at full speed
would throttle the next purchase of somebody who is staying. The pace is
measured, not guessed: a delete costs one unit per kilobyte of the row, and
DynamoDB says what each batch spent.
"""

from __future__ import annotations

from collections.abc import Callable, Iterable, Iterator, Mapping, Sequence
import itertools
import time
from typing import TYPE_CHECKING

from personal_finance.shared.domain.value_objects import PosixTime


if TYPE_CHECKING:
    from mypy_boto3_dynamodb.client import DynamoDBClient
    from mypy_boto3_dynamodb.type_defs import (
        AttributeValueTypeDef,
        QueryInputTypeDef,
        WriteRequestUnionTypeDef,
    )

type RowKey = Mapping[str, AttributeValueTypeDef]

# Under half of the table's ceiling: the rest is for whoever is using the app.
UNITS_PER_SECOND = 10.0
# Rows of about a kilobyte, so a batch is about one second of that pace.
BATCH_SIZE = 10
# Rows read ahead of the deletes. Small, because a page is read at once and
# reads are capped too.
_PAGE_SIZE = 100
# How long to back off when DynamoDB took less than it was given.
_REFUSED_PAUSE_SECONDS = 1.0


def _delete_everything(_key: RowKey) -> bool:
    return False


class PacedRowDeleter:
    def __init__(
        self,
        *,
        client: DynamoDBClient,
        sleep: Callable[[float], None] = time.sleep,
        now: Callable[[], PosixTime] = PosixTime.now,
    ) -> None:
        self._client = client
        self._sleep = sleep
        self._now = now

    def delete_found(
        self,
        query: QueryInputTypeDef,
        *,
        key: Sequence[str],
        deadline: PosixTime,
        keep: Callable[[RowKey], bool] = _delete_everything,
        batch_size: int = BATCH_SIZE,
    ) -> bool:
        """Delete every row a query finds, except those `keep` holds on to.

        `key` names the table's own key, which is what a delete needs — not
        always what the query was made by, when it goes through an index.
        """
        return self.delete(
            table_name=query["TableName"],
            keys=(row for row in self._found(query, key=key) if not keep(row)),
            deadline=deadline,
            batch_size=batch_size,
        )

    def delete(
        self,
        *,
        table_name: str,
        keys: Iterable[RowKey],
        deadline: PosixTime,
        batch_size: int = BATCH_SIZE,
    ) -> bool:
        """Whether every row is gone. False means the deadline came first.

        Deleting a row that is not there is not an error, so being cut short
        and starting again always ends in the same place.
        """
        pending = iter(keys)

        while batch := list(itertools.islice(pending, batch_size)):
            requests: Sequence[WriteRequestUnionTypeDef] = [
                {"DeleteRequest": {"Key": key}} for key in batch
            ]

            while requests:
                if self._is_past(deadline):
                    return False

                response = self._client.batch_write_item(
                    RequestItems={table_name: requests},
                    ReturnConsumedCapacity="TOTAL",
                )
                spent = sum(
                    consumed.get("CapacityUnits", 0.0)
                    for consumed in response.get("ConsumedCapacity", [])
                )
                requests = response.get("UnprocessedItems", {}).get(table_name, [])
                self._sleep(
                    max(
                        spent / UNITS_PER_SECOND,
                        _REFUSED_PAUSE_SECONDS if requests else 0.0,
                    ),
                )

        return True

    def _is_past(self, deadline: PosixTime) -> bool:
        return self._now().to_datetime() >= deadline.to_datetime()

    def _found(
        self,
        query: QueryInputTypeDef,
        *,
        key: Sequence[str],
    ) -> Iterator[RowKey]:
        request: QueryInputTypeDef = {**query, "Limit": _PAGE_SIZE}

        while True:
            response = self._client.query(**request)

            for item in response.get("Items", []):
                yield {name: item[name] for name in key}

            start_key = response.get("LastEvaluatedKey")

            if not start_key:
                return

            request["ExclusiveStartKey"] = start_key
