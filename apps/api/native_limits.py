"""Durable fixed windows for the standalone PostgreSQL installation."""

from hashlib import sha256

from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.exc import SQLAlchemyError

from openbrand_core.storage.database import sql


class NativeLimits:
    def __init__(self, url):
        # A failed login rolls back its request transaction. Count it independently.
        # A dedicated small pool avoids waiting on the request's own connections.
        self.engine = create_engine(
            url,
            pool_size=2,
            max_overflow=0,
            pool_timeout=2,
            pool_pre_ping=True,
            hide_parameters=True,
            connect_args={"options": "-c statement_timeout=2000"},
        )
        with self.engine.begin() as db:
            db.exec_driver_sql("""
                create table if not exists ob_rate_windows (
                    bucket text primary key, attempts int not null, expires timestamptz not null
                );
                create index if not exists ob_rate_expiry on ob_rate_windows(expires);
            """)

    def close(self):
        self.engine.dispose()

    def check(self, key, maximum, seconds):
        try:
            with self.engine.begin() as db:
                count, retry = sql(
                    db,
                    """insert into ob_rate_windows as w(bucket, attempts, expires)
                       values(:bucket, 1, statement_timestamp()+make_interval(secs=>:seconds))
                       on conflict(bucket) do update set
                         attempts=case when w.expires<=statement_timestamp() then 1
                                       else least(w.attempts+1,:cap) end,
                         expires=case when w.expires<=statement_timestamp() then excluded.expires
                                      else w.expires end
                       returning attempts, greatest(1,ceil(extract(epoch from
                           expires-clock_timestamp()))::int)""",
                    bucket=sha256(key.encode()).hexdigest(),
                    seconds=seconds,
                    cap=maximum + 1,
                ).one()
        except SQLAlchemyError:
            raise HTTPException(
                503, "Проверка лимитов временно недоступна", headers={"Retry-After": "2"}
            ) from None
        if count > maximum:
            raise HTTPException(429, "Слишком много запросов", headers={"Retry-After": str(retry)})


def expire_auth_data(engine):
    with engine.begin() as db:
        sql(db, "delete from ob_rate_windows where expires<=now()")
    # Do not keep rate-window locks while an SMTP transaction holds a code row.
    with engine.begin() as db:
        sql(db, "delete from ob_codes where expires<=now()")
        sql(db, "delete from ob_invites where expires<=now()")
        sql(db, "delete from user_sessions where expires<=now()")
        sql(
            db,
            """delete from audit_logs where action='ob.login.failed'
                   and created<now()-interval '30 days'""",
        )
