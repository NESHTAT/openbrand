"""Loopback-only OpenBrand with persistent embedded PostgreSQL and a local scheduler."""
import importlib
import logging
import os
import secrets
import signal
import socket
import sys
import tomllib
from pathlib import Path
from threading import Event, Thread

import uvicorn
from alembic.migration import MigrationContext
from alembic.operations import Operations
from fastapi.responses import FileResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.trustedhost import TrustedHostMiddleware

from openbrand_core.storage.database import sql
from openbrand_core.storage.local import local_db

ROOT = Path(__file__).resolve().parent
LOCAL = Path(os.environ.get("OPENBRAND_DATA_DIR", ROOT / ".local"))
DIST = ROOT / "frontend/dist"


def initialize(engine):
    from apps.api.cli import create_admin
    from apps.api.report_mail import initialize_queue as initialize_report_mail
    from apps.api.security_mail import initialize_queue

    with engine.begin() as db:
        initialize_queue(db)
        db.exec_driver_sql("""
            create table if not exists users (
              id serial primary key, email text unique not null, name text not null, role text not null,
              region text not null, department text not null, password text, blocked boolean default false,
              pending boolean default false, temporary_until timestamptz, email_verified_at timestamptz
            );
            create table if not exists user_sessions (
              token text primary key, uid int references users on delete cascade,
              csrf text not null, expires timestamptz not null
            );
            alter table user_sessions add column if not exists id bigint generated always as identity;
            create unique index if not exists ob_session_id on user_sessions(id);
            alter table user_sessions add column if not exists created timestamptz;
            alter table user_sessions alter column created set default now();
            alter table user_sessions add column if not exists browser text;
            alter table user_sessions add column if not exists platform text;
            create index if not exists ob_session_owner on user_sessions(uid, expires);
            create table if not exists audit_logs (
              id bigserial primary key, uid int references users, action text not null,
              object_id int, created timestamptz default now()
            );
            create index if not exists ob_audit_actor on audit_logs(uid,id desc);
            create index if not exists ob_audit_target on audit_logs(object_id,id desc);
            create index if not exists ob_failed_login_time on audit_logs(created)
              where action='ob.login.failed';
        """)
        if not sql(db, "select to_regclass('public.ob_projects')").scalar():
            with Operations.context(MigrationContext.configure(db)):
                importlib.import_module("migrations.versions.030").upgrade()
        if not sql(db, "select to_regclass('public.ob_codes')").scalar():
            with Operations.context(MigrationContext.configure(db)):
                importlib.import_module("migrations.versions.031").upgrade()
        if not sql(db, "select to_regclass('public.ob_notifications')").scalar():
            with Operations.context(MigrationContext.configure(db)):
                importlib.import_module("migrations.versions.032").upgrade()
        if not sql(db, "select to_regclass('public.ob_invites')").scalar():
            with Operations.context(MigrationContext.configure(db)):
                importlib.import_module("migrations.versions.033").upgrade()
        if not sql(db, "select to_regclass('public.ob_source_retries')").scalar():
            with Operations.context(MigrationContext.configure(db)):
                importlib.import_module("migrations.versions.034").upgrade()
        if not sql(db, "select to_regclass('public.ob_digests')").scalar():
            with Operations.context(MigrationContext.configure(db)):
                importlib.import_module("migrations.versions.035").upgrade()
        if not sql(db, "select to_regclass('public.ob_project_access')").scalar():
            with Operations.context(MigrationContext.configure(db)):
                importlib.import_module("migrations.versions.036").upgrade()
        if not sql(db, "select to_regclass('public.ob_copies')").scalar():
            with Operations.context(MigrationContext.configure(db)):
                importlib.import_module("migrations.versions.037").upgrade()
        if not sql(db, "select to_regclass('public.ob_rotation')").scalar():
            with Operations.context(MigrationContext.configure(db)):
                importlib.import_module("migrations.versions.038").upgrade()
        if not sql(db, "select to_regclass('public.ob_identity_checks')").scalar():
            with Operations.context(MigrationContext.configure(db)):
                importlib.import_module("migrations.versions.039").upgrade()
        if not sql(db, "select to_regclass('public.ob_incidents')").scalar():
            with Operations.context(MigrationContext.configure(db)):
                importlib.import_module("migrations.versions.040").upgrade()
        if not sql(db, "select to_regclass('public.ob_incident_notices')").scalar():
            with Operations.context(MigrationContext.configure(db)):
                importlib.import_module("migrations.versions.041").upgrade()
        if not sql(db, "select to_regclass('public.ob_incident_rules')").scalar():
            with Operations.context(MigrationContext.configure(db)):
                importlib.import_module("migrations.versions.042").upgrade()
        if not sql(db, "select to_regclass('public.ob_relevance')").scalar():
            with Operations.context(MigrationContext.configure(db)):
                importlib.import_module("migrations.versions.043").upgrade()
        if not sql(db, "select to_regclass('public.ob_optimizations')").scalar():
            with Operations.context(MigrationContext.configure(db)):
                importlib.import_module("migrations.versions.044").upgrade()
        if not sql(db, "select to_regclass('public.ob_digest_schedule')").scalar():
            with Operations.context(MigrationContext.configure(db)):
                importlib.import_module("migrations.versions.045").upgrade()
        initialize_report_mail(db)
        if sql(db, "select 1 from users where role='super' limit 1").scalar():
            return
    credentials = LOCAL / "Вход.txt"
    if not credentials.exists():
        with credentials.open("x", encoding="utf-8") as file:
            file.write("openBrand · локальная учётная запись\nЛогин: openbrand@example.org\n"
                       f"Пароль: {secrets.token_urlsafe(20)}\n")
    _, login, password = credentials.read_text(encoding="utf-8").splitlines()
    create_admin(login.removeprefix("Логин: "), password.removeprefix("Пароль: "))


def mount_frontend(app):
    @app.get("/site", include_in_schema=False)
    def website():
        return RedirectResponse("/site/")

    app.mount("/site", StaticFiles(directory=DIST / "site", html=True))

    @app.get("/{route:path}", include_in_schema=False)
    def spa(route: str):
        target = (DIST / route).resolve()
        if target.is_relative_to(DIST) and target.is_file():
            return FileResponse(target)
        if route.startswith(("api/", "assets/", "fonts/")):
            from fastapi import HTTPException
            raise HTTPException(404)
        return FileResponse(DIST / "index.html")


def serve(engine, listener=None):
    from apps.api.main import app
    from apps.api.native_limits import NativeLimits, expire_auth_data
    from apps.api.openbrand_runs import tick
    from apps.api.report_mail import run as send_reports
    from apps.api.security_mail import run as send_alerts
    from backup import run as backup_worker

    app.state.limiter = NativeLimits(engine.url)
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])
    mount_frontend(app)
    stop = Event()
    app.state.scheduler = "starting"

    def worker():
        while not stop.is_set():
            try:
                expire_auth_data(engine)
            except Exception:
                logging.getLogger("openbrand.scheduler").exception("Account cleanup failed")
            try:
                tick(engine)
                app.state.scheduler = "ok"
            except Exception:
                app.state.scheduler = "error"
                logging.getLogger("openbrand.scheduler").exception("OpenBrand scheduler failed")
            stop.wait(60)

    thread = Thread(target=worker, name="openbrand-scheduler")
    alerts = Thread(target=send_alerts, args=(engine, stop), name="openbrand-security-mail")
    reports = Thread(target=send_reports, args=(engine, stop), name="openbrand-report-mail")
    backups = Thread(target=backup_worker, args=(engine, stop), name="openbrand-backup")
    backups.start()
    thread.start()
    alerts.start()
    reports.start()
    try:
        config = uvicorn.Config(app, host="127.0.0.1", port=18740, proxy_headers=False, access_log=False)
        server = uvicorn.Server(config)
        if "--desktop-pipe" in sys.argv:
            def wait_for_exit():
                sys.stdin.buffer.read(1)
                server.should_exit = True

            Thread(target=wait_for_exit, daemon=True).start()
        server.run(sockets=[listener] if listener else None)
    finally:
        stop.set()
        thread.join()
        alerts.join()
        reports.join()
        backups.join()
        app.state.limiter.close()


if __name__ == "__main__":
    # Uvicorn replays SIGTERM after shutdown. Unwind local_db so PostgreSQL stops too.
    def terminate(signum, frame):
        raise SystemExit(0)

    signal.signal(signal.SIGTERM, terminate)
    os.chdir(ROOT)
    os.umask(0o077)
    settings = LOCAL / "settings.toml"
    if settings.exists():
        with settings.open("rb") as file:
            config = tomllib.load(file)
        for key in ("SMTP_HOST", "SMTP_FROM", "SMTP_PORT", "SMTP_USER", "SMTP_PASSWORD",
                    "SMTP_CODE_SECRET", "SMTP_SECURITY", "REGISTRATION_MODE", "RSS_HOSTS",
                     "OB_DIRECTORY_URL", "OB_SEARCH_RSS_URL", "OB_OPERATOR_HOSTS"):
            if key in config:
                os.environ[key] = str(config[key])
    os.environ.update(OB_NATIVE="1", OB_ONLY="1", OB_DEMO="0", COOKIE_SECURE="0",
                      REDIS_URL="redis://127.0.0.1:1")
    with socket.socket() as listener:
        option = socket.SO_EXCLUSIVEADDRUSE if os.name == "nt" else socket.SO_REUSEADDR
        listener.setsockopt(socket.SOL_SOCKET, option, 1)
        try:
            listener.bind(("127.0.0.1", 18740))
            listener.listen()
        except OSError:
            raise SystemExit(78)
        with local_db(LOCAL / "native-db") as database:
            initialize(database)
            if "OPENBRAND_DATA_DIR" in os.environ:
                (LOCAL / "desktop.pid").write_text(str(os.getpid()))
            serve(database, listener)
