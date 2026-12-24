"""Transactional notification queue for the local OpenBrand installation."""

import logging
import os
from datetime import UTC

from sqlalchemy.exc import SQLAlchemyError

from openbrand_core.storage.database import sql

from . import mail

_EVENTS = {
    "password": "Пароль изменён",
    "reset": "Пароль восстановлен по почте",
    "recovery": "Для восстановления доступа использован резервный код",
    "email": "Адрес входа изменён",
}
_LOG = logging.getLogger("openbrand.security_mail")


def initialize_queue(db):
    db.exec_driver_sql("""
        create table if not exists ob_security_mail (
            id bigserial primary key, recipient text not null, kind text not null,
            created timestamptz not null default now(), due timestamptz not null default now(),
            attempts smallint not null default 0
        );
        create index if not exists ob_security_mail_due on ob_security_mail(due,id);
    """)


def enabled():
    return bool(os.getenv("OB_NATIVE") == "1" and mail.enabled() and os.getenv("SMTP_FROM"))


def enqueue(db, uid, kind):
    if enabled():
        # Snapshot the verified recipient before an address change, never the new address.
        sql(
            db,
            """insert into ob_security_mail(recipient,kind)
                   select email,:kind from users where id=:uid and email_verified_at is not null""",
            uid=uid,
            kind=kind,
        )


def send_one(engine):
    with engine.begin() as db:
        message = (
            sql(
                db,
                """select id,recipient,kind,created,attempts from ob_security_mail
            where due<=now() and created>now()-interval '24 hours'
            order by due,id limit 1 for update skip locked""",
            )
            .mappings()
            .first()
        )
        if not message:
            return False
        event = _EVENTS[message["kind"]]
        when = message["created"].astimezone(UTC).strftime("%d.%m.%Y %H:%M UTC")
        try:
            mail.send_message(
                message["recipient"],
                f"OpenBrand · {event}",
                f"{event}. Время события: {when}.\n\n"
                "Если это были не вы, обратитесь к администратору OpenBrand. "
                "Никому не сообщайте пароль и коды подтверждения.",
            )
        except (OSError, KeyError, ValueError, OverflowError):
            retries = message["attempts"]
            if retries < 4:
                sql(
                    db,
                    """update ob_security_mail set attempts=attempts+1,
                       due=clock_timestamp()+make_interval(mins=>:delay) where id=:id""",
                    delay=5**retries,
                    id=message["id"],
                )
                return True
            _LOG.warning("Security mail retry limit reached for job %s", message["id"])
        sql(db, "delete from ob_security_mail where id=:id", id=message["id"])
        return True


def run(engine, stop):
    while not stop.is_set():
        try:
            with engine.begin() as db:
                sql(db, "delete from ob_security_mail where created<=now()-interval '24 hours'")
            if enabled():
                for _ in range(10):
                    if stop.is_set() or not send_one(engine):
                        break
        except SQLAlchemyError:
            _LOG.error("Security mail queue unavailable")
        stop.wait(15)
