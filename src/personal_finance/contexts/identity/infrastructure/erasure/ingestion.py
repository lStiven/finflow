"""Ingestion's part in deleting an account, through its published use case."""

from __future__ import annotations

from personal_finance.contexts.identity.domain.value_objects import Email
from personal_finance.contexts.ingestion.application.erasure import (
    EraseUserDataCommand,
    EraseUserDataUseCase,
)
from personal_finance.contexts.ingestion.application.ports import UserMail
from personal_finance.contexts.ingestion.domain.value_objects import EmailAddress
from personal_finance.contexts.ingestion.infrastructure.ingest.gmail import (
    GmailAccount,
    ingest_account,
)
from personal_finance.contexts.ingestion.infrastructure.ingest.user_mail import (
    GmailUserMail,
    NoUserMail,
)
from personal_finance.contexts.ingestion.infrastructure.persistence.erasure import (
    DynamoDBUserData,
)
from personal_finance.shared.domain.value_objects import PosixTime, UserId
from personal_finance.shared.infrastructure.aws.paced_deletion import PacedRowDeleter
from personal_finance.shared.infrastructure.aws.session import get_dynamodb_client
from personal_finance.shared.infrastructure.config.settings import (
    get_aws_settings,
    get_identity_settings,
    get_ingestion_settings,
)


class IngestionDataEraser:
    context = "ingestion"

    def __init__(self, *, use_case: EraseUserDataUseCase) -> None:
        self._use_case = use_case

    def erase(
        self,
        *,
        user_id: UserId,
        email: Email | None,
        deadline: PosixTime,
    ) -> bool:
        return self._use_case.execute(
            EraseUserDataCommand(
                user_id=user_id,
                deadline=deadline,
                contact=EmailAddress(email.value) if email is not None else None,
            ),
        )


def build_ingestion_eraser() -> IngestionDataEraser:
    settings = get_ingestion_settings()

    return IngestionDataEraser(
        use_case=EraseUserDataUseCase(
            data=DynamoDBUserData(
                rows=PacedRowDeleter(client=get_dynamodb_client()),
                notifications_table=settings.notifications_table,
                inboxes_table=settings.user_inboxes_table,
            ),
            mail=build_user_mail(),
        ),
    )


def build_user_mail() -> UserMail:
    """The deployment's mailbox, or a refusal to start without it.

    A developer's machine never touches one, even if it holds a credential:
    whatever is in there belongs to people of another deployment.
    """
    if get_aws_settings().is_local:
        return NoUserMail()

    ingestion = get_ingestion_settings()
    identity = get_identity_settings()

    if not ingestion.ingest_mailbox_configured or not identity.mail_configured:
        raise ValueError(
            "The mailbox that receives and the one that sends need their "
            "address and App Password: without them a deleted account would "
            "leave its mail behind. See docs/deploy.md.",
        )

    return GmailUserMail(
        received=ingest_account(ingestion),
        # The same App Password sends and reads: Gmail grants the account, not
        # a protocol. IMAP is where the other mailbox is already read from.
        sent=GmailAccount(
            host=ingestion.ingest_mailbox_host,
            port=ingestion.ingest_mailbox_port,
            address=identity.mail_login,
            app_password=identity.mail_app_password.get_secret_value(),
        ),
        sender=EmailAddress(identity.mail_from_address),
        base_address=EmailAddress(ingestion.ingest_mailbox_address),
    )
