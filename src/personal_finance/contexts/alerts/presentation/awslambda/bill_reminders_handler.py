"""Lambda entry point for the morning's bill reminders, fired by a schedule.

Raising is how a run asks to be retried, as in `weekly_summary_handler`: the
second run sends only what the first could not.
"""

from __future__ import annotations

import dataclasses

from personal_finance.contexts.alerts.presentation.cli.run_bill_reminders import run
from personal_finance.shared.infrastructure.observability.logging_config import (
    configure_logging,
)


def handler(_event: object, _context: object) -> dict[str, int]:
    configure_logging()

    return dataclasses.asdict(run())
