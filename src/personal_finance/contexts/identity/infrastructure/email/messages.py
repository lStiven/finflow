"""What this deployment's credential mail actually says.

In Spanish, because everyone this deployment serves reads it. Plain text
alongside the HTML, because a mail client that shows only the text part must
still show a usable code.

Nothing here interpolates anything a stranger typed. The address is not echoed
into the body, the code is six digits this process generated, and the link is
built from configured base plus a token this process generated — so there is
no path from a registration form into somebody else's inbox. The one value
that is *not* ours is the address in the envelope, and `smtp.py` refuses one
with a line break in it before it reaches a header.
"""

from __future__ import annotations

import dataclasses
import html


@dataclasses.dataclass(frozen=True, slots=True, kw_only=True)
class MailMessage:
    subject: str
    text: str
    html: str


_SIGNATURE_TEXT = "\n\n— Finflow"
_STYLE = (
    "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,"
    "Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;color:#1a1a1a"
)


def _page(body: str) -> str:
    return f'<div style="{_STYLE}">{body}<p style="color:#777">— Finflow</p></div>'


def verification_code(*, code: str, expires_in_minutes: int) -> MailMessage:
    return MailMessage(
        subject=f"Tu código de verificación de Finflow: {code}",
        text=(
            "Alguien está creando una cuenta de Finflow con este correo.\n\n"
            f"Tu código es: {code}\n\n"
            f"Vence en {expires_in_minutes} minutos y solo sirve una vez.\n"
            "Si no fuiste tú, ignora este mensaje: sin el código no se crea "
            "ninguna cuenta." + _SIGNATURE_TEXT
        ),
        html=_page(
            "<p>Alguien está creando una cuenta de Finflow con este "
            "correo.</p>"
            f'<p style="font-size:30px;letter-spacing:6px;font-weight:700">'
            f"{html.escape(code)}</p>"
            f"<p>Vence en {expires_in_minutes} minutos y solo sirve una "
            "vez.</p>"
            "<p>Si no fuiste tú, ignora este mensaje: sin el código no se "
            "crea ninguna cuenta.</p>",
        ),
    )


def registration_attempt_on_existing_account() -> MailMessage:
    """Sent instead of a code when the address already has an account.

    It exists so that the endpoint answers the same way either way. It is also
    the only warning the owner would ever get that somebody is trying their
    address, so it says what to do about it.
    """
    return MailMessage(
        subject="Ya tienes una cuenta de Finflow",
        text=(
            "Alguien intentó crear una cuenta de Finflow con este correo, "
            "pero ya existe una.\n\n"
            "Si fuiste tú, inicia sesión con tu contraseña. Si no la "
            "recuerdas, usa la opción de recuperarla.\n"
            "Si no fuiste tú, no hay nada que hacer: no se creó ni se "
            "modificó ninguna cuenta." + _SIGNATURE_TEXT
        ),
        html=_page(
            "<p>Alguien intentó crear una cuenta de Finflow con este correo, "
            "pero ya existe una.</p>"
            "<p>Si fuiste tú, inicia sesión con tu contraseña. Si no la "
            "recuerdas, usa la opción de recuperarla.</p>"
            "<p>Si no fuiste tú, no hay nada que hacer: no se creó ni se "
            "modificó ninguna cuenta.</p>",
        ),
    )


def password_reset(*, link: str, expires_in_minutes: int) -> MailMessage:
    return MailMessage(
        subject="Restablece tu contraseña de Finflow",
        text=(
            "Pediste restablecer la contraseña de tu cuenta de Finflow.\n\n"
            f"Abre este enlace para elegir una nueva:\n{link}\n\n"
            f"Vence en {expires_in_minutes} minutos y solo sirve una vez.\n"
            "Si no fuiste tú, ignora este mensaje: tu contraseña actual "
            "sigue funcionando y nadie puede cambiarla sin este enlace."
            + _SIGNATURE_TEXT
        ),
        html=_page(
            "<p>Pediste restablecer la contraseña de tu cuenta de "
            "Finflow.</p>"
            f'<p><a href="{html.escape(link, quote=True)}">Elegir una nueva '
            "contraseña</a></p>"
            f"<p>Vence en {expires_in_minutes} minutos y solo sirve una "
            "vez.</p>"
            "<p>Si no fuiste tú, ignora este mensaje: tu contraseña actual "
            "sigue funcionando y nadie puede cambiarla sin este enlace.</p>",
        ),
    )


def password_reset_for_unknown_account() -> MailMessage:
    """Sent when the address asking for a reset has no account.

    The alternative — sending nothing — would make the endpoint answer "is
    this address registered?" by whether mail arrives.
    """
    return MailMessage(
        subject="Restablece tu contraseña de Finflow",
        text=(
            "Alguien pidió restablecer la contraseña de una cuenta de "
            "Finflow con este correo, pero no hay ninguna cuenta "
            "registrada aquí.\n\n"
            "Si fuiste tú, revisa si te registraste con otra dirección, o "
            "crea una cuenta nueva.\n"
            "Si no fuiste tú, ignora este mensaje." + _SIGNATURE_TEXT
        ),
        html=_page(
            "<p>Alguien pidió restablecer la contraseña de una cuenta de "
            "Finflow con este correo, pero no hay ninguna cuenta registrada "
            "aquí.</p>"
            "<p>Si fuiste tú, revisa si te registraste con otra dirección, o "
            "crea una cuenta nueva.</p>"
            "<p>Si no fuiste tú, ignora este mensaje.</p>",
        ),
    )


def registration_attempt_on_account_being_deleted() -> MailMessage:
    """Sent instead of a code while the previous account is being emptied.

    The address stays taken until then, and "you already have an account"
    would send its owner to a door that no longer opens.
    """
    return MailMessage(
        subject="Tu cuenta anterior de Finflow todavía se está borrando",
        text=(
            "Alguien intentó crear una cuenta de Finflow con este correo, "
            "pero la anterior todavía se está borrando.\n\n"
            "Si fuiste tú, inténtalo de nuevo en una hora: cuando termine, "
            "podrás registrarte desde cero.\n"
            "Si no fuiste tú, no hay nada que hacer." + _SIGNATURE_TEXT
        ),
        html=_page(
            "<p>Alguien intentó crear una cuenta de Finflow con este correo, "
            "pero la anterior todavía se está borrando.</p>"
            "<p>Si fuiste tú, inténtalo de nuevo en una hora: cuando termine, "
            "podrás registrarte desde cero.</p>"
            "<p>Si no fuiste tú, no hay nada que hacer.</p>",
        ),
    )


# What only the person can do. Finflow never had access to their Gmail, and a
# bot cannot delete a chat from somebody's phone.
_STEPS_LEFT = (
    (
        "Quita el reenvío en Gmail",
        "En un computador, abre Gmail y entra a Configuración → Ver toda la "
        "configuración → «Reenvío y correo POP/IMAP». Si el reenvío está "
        "activo, elige «Inhabilitar el reenvío», y quita la dirección de "
        "Finflow de la lista.",
    ),
    (
        "Borra el filtro",
        "En la misma pantalla, en «Filtros y direcciones bloqueadas», borra "
        "el que reenvía los correos de tu banco a Finflow. Mientras exista, "
        "esos correos seguirán saliendo; los que lleguen aquí van a la "
        "papelera, sin guardarse en la aplicación.",
    ),
    (
        "Borra el chat de Telegram",
        "Si lo conectaste, abre el chat del bot de Finflow, bórralo y "
        "bloquea el bot. Los avisos que ya te mandamos están en tu "
        "teléfono y nosotros no podemos quitarlos.",
    ),
    (
        "Revisa lo que descargaste",
        "Si exportaste tus movimientos, el archivo sigue en tu equipo.",
    ),
)


def account_closed() -> MailMessage:
    """The steps left after deleting an account.

    It names nothing of theirs — no address, bank or figure — and says what
    outlives the deletion, because "everything is gone" would not be true.
    """
    steps_text = "\n\n".join(
        f"{number}. {title}\n{detail}"
        for number, (title, detail) in enumerate(_STEPS_LEFT, start=1)
    )
    steps_html = "".join(
        f"<li><strong>{html.escape(title)}.</strong> {html.escape(detail)}</li>"
        for title, detail in _STEPS_LEFT
    )

    return MailMessage(
        subject="Cerraste tu cuenta de Finflow: lo que te queda por hacer",
        text=(
            "Tu cuenta está cerrada y ya estamos borrando tus datos. Tarda "
            "unos 30 minutos y no se puede deshacer.\n\n"
            "Hay cosas que solo puedes hacer tú:\n\n"
            f"{steps_text}\n\n"
            "Lo que tarda más: las copias de seguridad se borran solas en "
            "un máximo de 35 días, y los correos que recibimos pasan 30 días "
            "en la papelera de nuestro buzón.\n\n"
            "Si no fuiste tú, alguien conoce tu contraseña: cámbiala en "
            "cualquier otro sitio donde la uses." + _SIGNATURE_TEXT
        ),
        html=_page(
            "<p>Tu cuenta está cerrada y ya estamos borrando tus datos. "
            "Tarda unos 30 minutos y no se puede deshacer.</p>"
            "<p>Hay cosas que solo puedes hacer tú:</p>"
            f"<ol>{steps_html}</ol>"
            "<p>Lo que tarda más: las copias de seguridad se borran solas en "
            "un máximo de 35 días, y los correos que recibimos pasan 30 días "
            "en la papelera de nuestro buzón.</p>"
            "<p>Si no fuiste tú, alguien conoce tu contraseña: cámbiala en "
            "cualquier otro sitio donde la uses.</p>",
        ),
    )
