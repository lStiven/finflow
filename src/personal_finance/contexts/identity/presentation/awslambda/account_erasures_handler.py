"""Lambda entry point for deleting accounts, fired every fifteen minutes.

Raising is what puts a failed run on the metric its alarm watches. Nothing is
lost by it: whatever is left is still pending for the next run.
"""

from __future__ import annotations

import dataclasses

from personal_finance.contexts.identity.presentation.cli.run_account_erasures import (
    run,
)
from personal_finance.shared.infrastructure.observability.logging_config import (
    configure_logging,
)


def handler(_event: object, _context: object) -> dict[str, int]:
    configure_logging()

    return dataclasses.asdict(run())
