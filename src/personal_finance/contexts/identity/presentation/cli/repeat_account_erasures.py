"""Delete again everybody who had already left, after restoring a backup.

    just account-erasures-repeat

A backup brings back the data of people whose account was deleted after it was
taken. This closes those accounts and starts every deletion over, those still
under way included; the next runs of the sweep do the rest. Nobody else is touched, and
running it when nothing was restored deletes nothing.

`account_erasures` itself must never be restored: it is the list this reads.
"""

from __future__ import annotations

import argparse

from personal_finance.contexts.identity.application.account_erasure import (
    RepeatAccountErasuresUseCase,
)
from personal_finance.contexts.identity.infrastructure.persistence.dynamodb import (
    DynamoDBUserRepository,
)
from personal_finance.contexts.identity.infrastructure.persistence.erasures_dynamodb import (  # noqa: E501
    DynamoDBAccountErasureRepository,
)
from personal_finance.shared.infrastructure.aws.session import get_dynamodb_client
from personal_finance.shared.infrastructure.config.settings import (
    get_identity_settings,
)
from personal_finance.shared.infrastructure.observability.logging_config import (
    configure_logging,
)


def run() -> int:
    settings = get_identity_settings()
    client = get_dynamodb_client()
    users = DynamoDBUserRepository(client=client, table_name=settings.users_table)

    return RepeatAccountErasuresUseCase(
        erasures=DynamoDBAccountErasureRepository(
            client=client,
            table_name=settings.erasures_table,
            users_table=settings.users_table,
        ),
        users=users,
        directory=users,
    ).execute()


def main() -> None:
    configure_logging()
    argparse.ArgumentParser(description=__doc__).parse_args()

    print(f"{run()} borrados puestos de nuevo en la cola")


if __name__ == "__main__":
    main()
