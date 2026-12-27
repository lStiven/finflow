import pytest

from personal_finance.contexts.identity.infrastructure.erasure import ingestion
from personal_finance.contexts.ingestion.infrastructure.ingest.user_mail import (
    GmailUserMail,
    NoUserMail,
)
from personal_finance.shared.infrastructure.config.settings import (
    AwsSettings,
    IdentitySettings,
    IngestionSettings,
)


MAILBOX = {
    "INGESTION_INGEST_MAILBOX_ADDRESS": "finflowtest@gmail.com",
    "INGESTION_INGEST_MAILBOX_APP_PASSWORD": "secret",
    "IDENTITY_MAIL_FROM_ADDRESS": "finflowtest@gmail.com",
    "IDENTITY_MAIL_APP_PASSWORD": "secret",
}


@pytest.fixture
def configured(monkeypatch: pytest.MonkeyPatch) -> pytest.MonkeyPatch:
    for name, value in MAILBOX.items():
        monkeypatch.setenv(name, value)

    for name, settings in (
        ("get_aws_settings", AwsSettings),
        ("get_ingestion_settings", IngestionSettings),
        ("get_identity_settings", IdentitySettings),
    ):
        monkeypatch.setitem(settings.model_config, "env_file", None)
        monkeypatch.setattr(ingestion, name, settings)

    return monkeypatch


def test_a_developers_machine_never_touches_a_mailbox_it_has_the_keys_to(
    configured: pytest.MonkeyPatch,
) -> None:
    configured.setenv("ENVIRONMENT", "local")

    assert isinstance(ingestion.build_user_mail(), NoUserMail)


def test_a_deployment_deletes_the_mail_too(configured: pytest.MonkeyPatch) -> None:
    configured.setenv("ENVIRONMENT", "production")

    assert isinstance(ingestion.build_user_mail(), GmailUserMail)


@pytest.mark.parametrize("missing", list(MAILBOX))
def test_a_deployment_without_its_mailbox_refuses_to_say_it_is_done(
    configured: pytest.MonkeyPatch,
    missing: str,
) -> None:
    configured.setenv("ENVIRONMENT", "production")
    configured.setenv(missing, "")

    with pytest.raises(ValueError, match="App Password"):
        ingestion.build_user_mail()
