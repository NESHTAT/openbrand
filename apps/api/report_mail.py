"""Opt-in delivery of closed calendar digests for the native installation."""

import logging
import os
from typing import Literal

from fastapi import HTTPException
from pydantic import StrictBool
from sqlalchemy.exc import SQLAlchemyError

from openbrand_core.search.strategy import Strict
from openbrand_core.storage.database import rows, sql

from . import mail, security_mail
from .core import audit

LOG = logging.getLogger("openbrand.report_mail")


def initialize_queue(db):
    db.exec_driver_sql("""
        create table if not exists ob_report_mail (
            project integer references ob_projects(id) on delete cascade,
            period text check(period in ('day','week')),
            format text not null check(format in ('pdf','xlsx','docx')),
            verified_at timestamptz not null, since timestamptz not null default now(),
            last_end timestamptz, status text, attempts integer not null default 0,
            retry_at timestamptz, primary key(project,period)
        )
    """)


class Subscription(Strict):
    period: Literal["day", "week"]
    enabled: StrictBool
    format: Literal["pdf", "docx", "xlsx"] = "pdf"


def register(router, User, DB, project, lock_writer, limit):
    path = "/openbrand/projects/{pid}/report-mail"

    @router.get(path)
    def settings(pid: int, u: User, db: DB):
        if os.getenv("OB_NATIVE") != "1":
            raise HTTPException(404)
        p = project(db, u, pid)
        subscriptions = rows(
            db,
            """select period,format,last_end,attempts,
                      case when status='retry' and last_end<=now()-interval '24 hours'
                           then 'expired' else status end as status,
                      case when last_end>now()-interval '24 hours' then retry_at end as retry_at
                           from ob_report_mail where project=:pid and verified_at=:verified
                           order by period""",
            pid=pid,
            verified=u["email_verified_at"],
        )
        return {"active": p["active"], "smtp": security_mail.enabled(), "subscriptions": subscriptions}

    @router.post(path)
    def configure(pid: int, x: Subscription, u: User, db: DB):
        if os.getenv("OB_NATIVE") != "1":
            raise HTTPException(404)
        lock_writer(db, u)
        project(db, u, pid, True)
        limit(f"ob:report-mail:{u['id']}", 20, 60)
        if x.enabled:
            if not u["email_verified_at"]:
                raise HTTPException(403, "Подтвердите адрес почты")
            if not security_mail.enabled():
                raise HTTPException(503, "Почта не настроена")
            sql(
                db,
                """insert into ob_report_mail(project,period,format,verified_at)
                   values(:pid,:period,:fmt,:verified)
                   on conflict(project,period) do update set format=excluded.format,
                   verified_at=excluded.verified_at""",
                pid=pid,
                period=x.period,
                fmt=x.format,
                verified=u["email_verified_at"],
            )
        else:
            sql(
                db,
                "delete from ob_report_mail where project=:pid and period=:period",
                pid=pid,
                period=x.period,
            )
        audit(db, u["id"], "ob.report_mail." + ("enable." if x.enabled else "disable.") + x.period, pid)
        return {"ok": True}


def send_one(engine):
    if not security_mail.enabled():
        return False
    from reportlab.platypus.doctemplate import LayoutError

    from .brand_reports import MIME, render

    with engine.begin() as db:
        # The digest is the durable payload. Lock the subscription until SMTP returns;
        # a second worker skips this delivery instead of sending the same attachment.
        job = (
            sql(
                db,
                """select p.id,p.version,p.owner,s.config,u.email,m.period,m.format,
                m.last_end,m.attempts,d.period_end,d.summary
            from ob_report_mail m join ob_projects p on p.id=m.project
            join ob_strategies s on s.project=p.id and s.version=p.version
            join users u on u.id=p.owner and u.email_verified_at=m.verified_at
            join lateral (
                select period_end,summary from ob_digests
                where project=p.id and version=p.version and period=m.period
                  and period_end>m.since and period_end<=now()
                  and period_end>now()-interval '24 hours'
                order by period_end desc limit 1
            ) d on true
            where p.active and not u.blocked and not u.pending
              and u.role in ('super','admin','analyst','manager')
              and (m.last_end is null or m.last_end<d.period_end
                   or (m.last_end=d.period_end and m.retry_at<=now()))
            order by d.period_end,p.id,m.period limit 1
            for update of m skip locked for share of u,p skip locked""",
            )
            .mappings()
            .first()
        )
        if not job:
            return False
        period, fmt = job["period"], job["format"]
        attempts = (job["attempts"] if job["last_end"] == job["period_end"] else 0) + 1
        name = f"openbrand-{job['id']}-{period}-{job['summary']['start'][:10]}.{fmt}"
        label = "Суточная" if period == "day" else "Недельная"
        delay = None
        try:
            content = render(job, period, job["summary"], fmt)
            body = job["summary"]["text"]
            if brief := job["summary"].get("brief"):
                body = f"{brief['headline']}\n\n{body}\n\n{brief['actions'][0]}"
            mail.send_message(
                job["email"],
                f"OpenBrand · {label} сводка · Проект {job['id']}",
                body,
                attachment=(name, MIME[fmt], content),
            )
            status = "sent"
        except (OSError, ValueError, KeyError, OverflowError, LayoutError):
            status = "failed"
            if attempts < 5:
                status = "retry"
                delay = 5 ** (attempts - 1)
        sql(
            db,
            """update ob_report_mail set last_end=:end,status=:status,attempts=:attempts,
                   retry_at=clock_timestamp()+make_interval(mins=>cast(:delay as integer))
                   where project=:pid and period=:period""",
            pid=job["id"],
            period=period,
            end=job["period_end"],
            status=status,
            attempts=attempts,
            delay=delay,
        )
        audit(db, job["owner"], f"ob.report_mail.{status}.{period}", job["id"])
        return True


def run(engine, stop):
    while not stop.is_set():
        try:
            for _ in range(5):
                if stop.is_set() or not send_one(engine):
                    break
        except SQLAlchemyError:
            LOG.error("Report mail queue unavailable")
        stop.wait(30)
