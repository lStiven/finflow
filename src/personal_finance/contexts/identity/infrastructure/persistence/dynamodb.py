from __future__ import annotations

from contextlib import suppress
from typing import TYPE_CHECKING
import uuid

from botocore.exceptions import ClientError

from personal_finance.contexts.identity.application.contacts import AccountContact
from personal_finance.contexts.identity.domain.entities import User
from personal_finance.contexts.identity.domain.value_objects import (
    Email,
    PasswordHash,
    PersonName,
)
from personal_finance.shared.domain.value_objects import PosixTime, UserId


if TYPE_CHECKING:
    from mypy_boto3_dynamodb.client import DynamoDBClient
    from mypy_boto3_dynamodb.type_defs import (
        AttributeValueTypeDef,
        TransactWriteItemTypeDef,
    )


PARTITION_KEY = "email"
CONDITIONAL_CHECK_FAILED = "ConditionalCheckFailed"
USER_ID_ATTRIBUTE = "user_id"
# `name` is a DynamoDB reserved word, so every expression that touches it has
# to reach it through an expression-attribute name.
NAME_ATTRIBUTE = "name"
_NAME_PLACEHOLDER = "#name"
# Which generation of the account's credentials is current. Absent on a record
# written before this attribute existed, which reads as the first generation —
# and every token cut before it lacks the claim entirely, so none of them
# verify anyway.
CREDENTIAL_VERSION_ATTRIBUTE = "credential_version"
# Present only on an account its owner deleted, while the rest of their data
# is still going.
CLOSED_AT_ATTRIBUTE = "closed_at"
# The table is keyed by email; this finds an account from the id everything
# outside Identity knows it by. It projects the name and nothing else — never
# the password hash, which has no business in a second copy.
USERS_BY_ID_INDEX = "by_user_id"


class CorruptUserItemError(Exception):
    """Raised when a stored user does not match the expected attribute shape."""


def _read_string(item: dict[str, AttributeValueTypeDef], key: str) -> str:
    value = item.get(key, {}).get("S")

    if value is None:
        raise CorruptUserItemError(f"Missing string attribute {key!r} on stored user")

    return value


def to_item(user: User) -> dict[str, AttributeValueTypeDef]:
    item: dict[str, AttributeValueTypeDef] = {
        PARTITION_KEY: {"S": user.email.value},
        USER_ID_ATTRIBUTE: {"S": str(user.id.value)},
        "password_hash": {"S": user.password_hash.value},
        "registered_at": {"N": str(user.registered_at.as_epoch_seconds())},
    }

    if user.name is not None:
        # Written only when there is one: an account without a name has no
        # attribute here rather than an empty string standing in for it.
        item[NAME_ATTRIBUTE] = {"S": user.name.value}

    item[CREDENTIAL_VERSION_ATTRIBUTE] = {"N": str(user.credential_version)}

    if user.closed_at is not None:
        item[CLOSED_AT_ATTRIBUTE] = {"N": str(user.closed_at.as_epoch_seconds())}

    return item


def to_entity(item: dict[str, AttributeValueTypeDef]) -> User:
    """Rebuild the aggregate from a stored item, with no pending events: what
    a previous attempt already published must never be replayed.
    """
    name = item.get(NAME_ATTRIBUTE, {}).get("S")
    credential_version = item.get(CREDENTIAL_VERSION_ATTRIBUTE, {}).get("N")
    closed_at = item.get(CLOSED_AT_ATTRIBUTE, {}).get("N")

    return User(
        id=UserId(value=uuid.UUID(_read_string(item, USER_ID_ATTRIBUTE))),
        email=Email(_read_string(item, PARTITION_KEY)),
        password_hash=PasswordHash(_read_string(item, "password_hash")),
        registered_at=PosixTime.from_epoch_seconds(
            int(item.get("registered_at", {}).get("N", "0")),
        ),
        name=PersonName(name) if name else None,
        credential_version=int(credential_version) if credential_version else 1,
        closed_at=(PosixTime.from_epoch_seconds(int(closed_at)) if closed_at else None),
    )


def close_account_update(user: User, *, table_name: str) -> TransactWriteItemTypeDef:
    """The one write that closes an account, on its own or in a transaction.

    Only `closed_at`, and only once: the first date is the true one.
    """
    if user.closed_at is None:
        raise ValueError("Cannot store an account as closed that is still open")

    return {
        "Update": {
            "TableName": table_name,
            "Key": {PARTITION_KEY: {"S": user.email.value}},
            "UpdateExpression": f"SET {CLOSED_AT_ATTRIBUTE} = :closed_at",
            "ConditionExpression": (
                f"{USER_ID_ATTRIBUTE} = :user_id "
                f"AND attribute_not_exists({CLOSED_AT_ATTRIBUTE})"
            ),
            "ExpressionAttributeValues": {
                ":closed_at": {"N": str(user.closed_at.as_epoch_seconds())},
                ":user_id": {"S": str(user.id.value)},
            },
        },
    }


def refused_by_condition(error: ClientError) -> bool:
    """Whether a cancelled transaction was refused, rather than throttled or
    in conflict — in which case nothing was written and nothing was decided."""
    reasons = error.response.get("CancellationReasons", [])

    return any(reason.get("Code") == CONDITIONAL_CHECK_FAILED for reason in reasons)


class DynamoDBUserRepository:
    """`UserRepository` backed by a table partitioned by email.

    Uniqueness relies on a conditional `PutItem`: the write only lands when
    the email is free, which is what makes two concurrent registrations for
    the same address resolve to exactly one account.
    """

    def __init__(self, *, client: DynamoDBClient, table_name: str) -> None:
        self._client = client
        self._table_name = table_name

    def add_if_new(self, user: User) -> User | None:
        try:
            self._client.put_item(
                TableName=self._table_name,
                Item=to_item(user),
                ConditionExpression=f"attribute_not_exists({PARTITION_KEY})",
                ReturnValuesOnConditionCheckFailure="ALL_OLD",
            )
        except self._client.exceptions.ConditionalCheckFailedException as error:
            item = error.response.get("Item")

            if item:
                return to_entity(item)

            return self.find_by_email(user.email)

        return None

    def rename(self, user: User) -> bool:
        """Set the stored name in place, leaving every other attribute alone.

        An `UpdateItem` rather than a `PutItem` of the whole aggregate: the
        password hash is not part of this change, so it is never rewritten
        from a copy that may have gone stale since it was read.
        """
        name = user.name

        if name is None:
            raise ValueError("Cannot store an absent name")

        try:
            self._client.update_item(
                TableName=self._table_name,
                Key={PARTITION_KEY: {"S": user.email.value}},
                UpdateExpression=f"SET {_NAME_PLACEHOLDER} = :name",
                # The id guard is what keeps this from landing on an account
                # that took over the address after the caller read theirs.
                ConditionExpression=(
                    f"attribute_exists({PARTITION_KEY}) "
                    f"AND {USER_ID_ATTRIBUTE} = :user_id"
                ),
                ExpressionAttributeNames={_NAME_PLACEHOLDER: NAME_ATTRIBUTE},
                ExpressionAttributeValues={
                    ":name": {"S": name.value},
                    ":user_id": {"S": str(user.id.value)},
                },
            )
        except self._client.exceptions.ConditionalCheckFailedException:
            return False

        return True

    def change_password(self, user: User) -> bool:
        """Set the stored password hash and the new credential version, at once.

        One `UpdateItem` for both, because they are one fact: a hash written
        without the version beside it would leave every already-issued token
        valid, which is the thing a password change exists to stop.
        """
        try:
            self._client.update_item(
                TableName=self._table_name,
                Key={PARTITION_KEY: {"S": user.email.value}},
                UpdateExpression=(
                    "SET password_hash = :password_hash, "
                    f"{CREDENTIAL_VERSION_ATTRIBUTE} = :version"
                ),
                # Same id guard `rename` uses: this must never land on an
                # account that took over the address after the caller read
                # theirs — nor on one closed since, whose owner is leaving.
                ConditionExpression=(
                    f"attribute_exists({PARTITION_KEY}) "
                    f"AND {USER_ID_ATTRIBUTE} = :user_id"
                    f" AND attribute_not_exists({CLOSED_AT_ATTRIBUTE})"
                ),
                ExpressionAttributeValues={
                    ":password_hash": {"S": user.password_hash.value},
                    ":version": {"N": str(user.credential_version)},
                    ":user_id": {"S": str(user.id.value)},
                },
            )
        except self._client.exceptions.ConditionalCheckFailedException:
            return False

        return True

    def close(self, user: User) -> bool:
        try:
            self._client.transact_write_items(
                TransactItems=[
                    close_account_update(user, table_name=self._table_name),
                ],
            )
        except self._client.exceptions.TransactionCanceledException as error:
            if refused_by_condition(error):
                return False

            raise

        return True

    def delete(self, user: User) -> None:
        # Refused means the address is somebody else's by now, or nobody's.
        with suppress(self._client.exceptions.ConditionalCheckFailedException):
            self._client.delete_item(
                TableName=self._table_name,
                Key={PARTITION_KEY: {"S": user.email.value}},
                ConditionExpression=f"{USER_ID_ATTRIBUTE} = :user_id",
                ExpressionAttributeValues={":user_id": {"S": str(user.id.value)}},
            )

    def find_contact(self, user_id: UserId) -> AccountContact | None:
        """`AccountContactDirectory`, from the by-id index.

        Eventually consistent, as every index read is: an account renamed a
        second ago may still answer to its old name.
        """
        items = self._client.query(
            TableName=self._table_name,
            IndexName=USERS_BY_ID_INDEX,
            KeyConditionExpression=f"{USER_ID_ATTRIBUTE} = :user_id",
            ExpressionAttributeValues={":user_id": {"S": str(user_id.value)}},
            Limit=1,
        ).get("Items", [])

        if not items:
            return None

        name = items[0].get(NAME_ATTRIBUTE, {}).get("S")

        return AccountContact(
            user_id=user_id,
            email=_read_string(items[0], PARTITION_KEY),
            name=name or None,
        )

    def find_by_email(self, email: Email) -> User | None:
        response = self._client.get_item(
            TableName=self._table_name,
            Key={PARTITION_KEY: {"S": email.value}},
            ConsistentRead=True,
        )
        item = response.get("Item")

        return to_entity(item) if item else None
