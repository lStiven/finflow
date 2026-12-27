from collections.abc import Sequence

from mypy_boto3_dynamodb.client import DynamoDBClient
import pytest

from personal_finance.shared.domain.value_objects import PosixTime
from personal_finance.shared.infrastructure.aws.paced_deletion import (
    UNITS_PER_SECOND,
    PacedRowDeleter,
)
from personal_finance.shared.infrastructure.aws.provisioning import provision_table


TABLE = "rows"
FAR_AWAY = PosixTime.from_epoch_seconds(9_000_000_000)


@pytest.fixture
def table(dynamodb_client: DynamoDBClient) -> DynamoDBClient:
    provision_table(
        dynamodb_client,
        table_name=TABLE,
        partition_key="owner",
        sort_key="row",
        sort_key_type="S",
        enable_ttl=False,
    )

    for owner in ("ana", "bruno"):
        for index in range(25):
            dynamodb_client.put_item(
                TableName=TABLE,
                Item={"owner": {"S": owner}, "row": {"S": f"{index:02}"}},
            )

    return dynamodb_client


def _rows(client: DynamoDBClient, owner: str) -> list[str]:
    items = client.query(
        TableName=TABLE,
        KeyConditionExpression="owner = :owner",
        ExpressionAttributeValues={":owner": {"S": owner}},
    )["Items"]

    return [item["row"].get("S", "") for item in items]


def _erase_ana(
    client: DynamoDBClient,
    *,
    pauses: list[float],
    clock: Sequence[int] | None = None,
    deadline: PosixTime = FAR_AWAY,
) -> bool:
    ticks = iter(clock or [0] * 1000)

    return PacedRowDeleter(
        client=client,
        sleep=pauses.append,
        now=lambda: PosixTime.from_epoch_seconds(next(ticks)),
    ).delete_found(
        {
            "TableName": TABLE,
            "KeyConditionExpression": "owner = :owner",
            "ExpressionAttributeValues": {":owner": {"S": "ana"}},
        },
        key=("owner", "row"),
        keep=lambda row: row["row"].get("S") == "07",
        deadline=deadline,
    )


def test_only_what_was_found_and_not_kept_goes(table: DynamoDBClient) -> None:
    assert _erase_ana(table, pauses=[])

    assert _rows(table, "ana") == ["07"]
    assert len(_rows(table, "bruno")) == 25


def test_the_pace_follows_what_dynamodb_says_each_batch_spent(
    table: DynamoDBClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    real = table.batch_write_item

    def heavy_rows(**request: object) -> dict[str, object]:
        """moto charges one unit however big the batch; DynamoDB does not."""
        answer = real(**request)  # pyright: ignore[reportArgumentType]

        return {**answer, "ConsumedCapacity": [{"CapacityUnits": 30.0}]}

    monkeypatch.setattr(table, "batch_write_item", heavy_rows)
    pauses: list[float] = []

    _erase_ana(table, pauses=pauses)

    assert pauses == [30.0 / UNITS_PER_SECOND] * 3


def test_it_stops_at_the_deadline_and_goes_on_where_it_was(
    table: DynamoDBClient,
) -> None:
    deadline = PosixTime.from_epoch_seconds(10)

    assert not _erase_ana(table, pauses=[], clock=[0, 5, 10], deadline=deadline)
    # Two batches fit before the clock ran out.
    assert len(_rows(table, "ana")) == 5
    assert _erase_ana(table, pauses=[])
    assert _rows(table, "ana") == ["07"]


def test_what_dynamodb_refuses_is_asked_for_again(
    table: DynamoDBClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    real = table.batch_write_item
    refusals = iter([True, False])

    def refuse_once(**request: object) -> object:
        if next(refusals, False):
            return {
                "UnprocessedItems": request["RequestItems"],
                "ConsumedCapacity": [{"CapacityUnits": 0.0}],
            }

        return real(**request)  # pyright: ignore[reportArgumentType]

    monkeypatch.setattr(table, "batch_write_item", refuse_once)
    pauses: list[float] = []

    assert _erase_ana(table, pauses=pauses)
    assert _rows(table, "ana") == ["07"]
    # Refused means the table is busy: it waits even though nothing was spent.
    assert pauses[0] >= 1.0
