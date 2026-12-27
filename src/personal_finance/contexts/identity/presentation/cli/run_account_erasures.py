"""Move every pending account deletion as far as it can go, once.

just account-erasures                      # what the schedule does
just account-erasures --minutes-later 11   # as if eleven minutes had passed

In the cloud the same thing runs from `account_erasures_handler` every fifteen
minutes. Each account needs two passes ten minutes apart, so on a laptop the
second one is run with `--minutes-later`.
"""

from __future__ import annotations

import argparse
from datetime import timedelta

from personal_finance.contexts.identity.application.account_erasure import (
    ErasureIncompleteError,
    ErasureRun,
    SweepAccountErasuresUseCase,
)
from personal_finance.contexts.identity.infrastructure.erasure.alerts import (
    build_alerts_eraser,
)
from personal_finance.contexts.identity.infrastructure.erasure.financial import (
    build_financial_eraser,
)
from personal_finance.contexts.identity.infrastructure.erasure.ingestion import (
    build_ingestion_eraser,
)
from personal_finance.contexts.identity.infrastructure.erasure.merchant import (
    build_merchant_eraser,
)
from personal_finance.contexts.identity.infrastructure.persistence.credentials_dynamodb import (  # noqa: E501
    DynamoDBCredentialRecords,
)
from personal_finance.contexts.identity.infrastructure.persistence.dynamodb import (
    DynamoDBUserRepository,
)
from personal_finance.contexts.identity.infrastructure.persistence.erasures_dynamodb import (  # noqa: E501
    DynamoDBAccountErasureRepository,
)
from personal_finance.shared.domain.value_objects import PosixTime
from personal_finance.shared.infrastructure.aws.session import get_dynamodb_client
from personal_finance.shared.infrastructure.config.settings import (
    get_identity_settings,
)
from personal_finance.shared.infrastructure.observability.logging_config import (
    configure_logging,
)


# The function is cut at five minutes; the minute left over is for whatever
# was under way when this ran out, a slow mailbox above all.
TIME_LIMIT = timedelta(minutes=4)


def build_sweep_use_case(
    *,
    ahead: timedelta = timedelta(0),
) -> SweepAccountErasuresUseCase:
    settings = get_identity_settings()
    client = get_dynamodb_client()
    users = DynamoDBUserRepository(client=client, table_name=settings.users_table)

    return SweepAccountErasuresUseCase(
        erasures=DynamoDBAccountErasureRepository(
            client=client,
            table_name=settings.erasures_table,
            users_table=settings.users_table,
        ),
        contexts=(
            # Ingestion first: without an address no new mail comes in for the
            # others to work on.
            build_ingestion_eraser(),
            build_financial_eraser(),
            build_merchant_eraser(),
            build_alerts_eraser(),
        ),
        users=users,
        directory=users,
        credentials=DynamoDBCredentialRecords(
            client=client,
            table_name=settings.challenges_table,
        ),
        clock=lambda: _later(ahead),
    )


def _later(delay: timedelta) -> PosixTime:
    return PosixTime.from_datetime(PosixTime.now().to_datetime() + delay)


def run(*, ahead: timedelta = timedelta(0)) -> ErasureRun:
    return build_sweep_use_case(ahead=ahead).execute(deadline=_later(TIME_LIMIT))


def main() -> None:
    configure_logging()
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--minutes-later",
        type=int,
        default=0,
        help="Run as if this many minutes had passed. Default: 0.",
    )
    arguments = parser.parse_args()

    try:
        result = run(ahead=timedelta(minutes=arguments.minutes_later))
    except ErasureIncompleteError as error:
        parser.exit(1, f"{error}\n")

    print(
        f"{result.pending} borrados pendientes: {result.finished} terminados, "
        f"{result.waiting} esperando la segunda pasada",
    )


if __name__ == "__main__":
    main()
