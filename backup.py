"""Private daily PostgreSQL snapshots and non-destructive offline recovery."""

import argparse
import hmac
import logging
import os
import re
import secrets
import subprocess
from datetime import UTC, datetime
from pathlib import Path
from tempfile import TemporaryDirectory

import pgserver

from openbrand_core.storage.local import local_db

LOCAL = Path(os.environ.get("OPENBRAND_DATA_DIR", Path(__file__).resolve().parent / ".local"))
BIN = Path(pgserver.__file__).parent / "pginstall/bin"
SKIP = ("user_sessions", "ob_codes", "ob_invites", "ob_security_mail", "ob_rate_windows")
NAME = re.compile(r"\d{4}-\d{2}-\d{2}")


def postgres(engine, tool, *args, **streams):
    url = engine.url
    subprocess.run(
        [
            BIN / (tool + (".exe" if os.name == "nt" else "")),
            "--no-password",
            "--host",
            url.query.get("host") or url.host,
            *(["--port", str(url.port)] if url.port else []),
            "--username",
            url.username,
            "--dbname",
            url.database,
            *args,
        ],
        check=True,
        env={**os.environ, "PGPASSWORD": url.password or ""},
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        timeout=600,
        **streams,
    )


def signature(file, key):
    if len(key) != 32:
        raise ValueError("Повреждён ключ резервных копий")
    mac = hmac.new(key, digestmod="sha256")
    while chunk := file.read(1024 * 1024):
        mac.update(chunk)
    return mac.digest()


def daily(engine, local=LOCAL, *, now=None):
    root = local / "backups"
    root.mkdir(mode=0o700, exist_ok=True)
    stamp = (now or datetime.now(UTC)).date().isoformat()
    target = root / stamp
    key = local / "backup.key"
    with (root / ".lock").open("a") as lock:
        if os.name == "nt":
            import msvcrt
            lock.seek(0)
            msvcrt.locking(lock.fileno(), msvcrt.LK_LOCK, 1)
        else:
            import fcntl
            fcntl.flock(lock, fcntl.LOCK_EX)
        if not key.exists():
            if any(NAME.fullmatch(p.name) for p in root.iterdir()):
                raise ValueError("Отсутствует исходный ключ резервных копий")
            with key.open("xb") as out:
                if os.name != "nt":
                    os.fchmod(out.fileno(), 0o600)
                out.write(secrets.token_bytes(32))
        if target.exists():
            return target
        with TemporaryDirectory(dir=root) as tmp:
            stage = Path(tmp)
            archive = stage / "database.dump"
            with archive.open("x+b") as out:
                if os.name != "nt":
                    os.fchmod(out.fileno(), 0o600)
                postgres(
                    engine,
                    "pg_dump",
                    "--format=custom",
                    "--no-owner",
                    "--no-acl",
                    *(f"--exclude-table-data=public.{table}" for table in SKIP),
                    stdout=out,
                )
                os.fsync(out.fileno())
                out.seek(0)
                (stage / "signature").write_bytes(signature(out, key.read_bytes()))
            subprocess.run(
                [BIN / ("pg_restore.exe" if os.name == "nt" else "pg_restore"), "--list", archive],
                check=True, stdout=subprocess.DEVNULL, timeout=60,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
            stage.rename(target)
        snapshots = sorted(
            p
            for p in root.iterdir()
            if NAME.fullmatch(p.name) and p.is_dir() and not p.is_symlink() and (p / "signature").is_file()
        )
        for old in snapshots[:-7]:
            if old != target:
                (old / "database.dump").unlink(missing_ok=True)
                (old / "signature").unlink()
                old.rmdir()
    return target


def restore(stamp, local=LOCAL, *, keep=False):
    if not NAME.fullmatch(stamp):
        raise ValueError("Укажите дату в формате ГГГГ-ММ-ДД")
    snapshot = local / "backups" / stamp
    destination = local / f"restored-{stamp}"
    if keep and destination.exists():
        raise FileExistsError(destination)
    with (snapshot / "database.dump").open("rb") as file:
        actual = signature(file, (local / "backup.key").read_bytes())
        if not hmac.compare_digest(actual, (snapshot / "signature").read_bytes()):
            raise ValueError("Подпись копии не совпадает")
        file.seek(0)
        with TemporaryDirectory(dir=local) as tmp:
            stage = Path(tmp) / "db"
            with local_db(stage) as engine:
                postgres(engine, "pg_restore", "--single-transaction", "--no-owner", "--no-acl", stdin=file)
                with engine.begin() as db:
                    db.exec_driver_sql("delete from ob_project_access where token is not null")
                    db.exec_driver_sql("update ob_projects set active=false where active")
                    counts = (
                        db.exec_driver_sql("""select
                        (select count(*) from users) as accounts,
                        (select count(*) from ob_projects) as projects,
                        (select count(*) from ob_mentions) as mentions,
                        (select count(*) from user_sessions) as sessions""")
                        .mappings()
                        .one()
                    )
                    if counts["sessions"]:
                        raise ValueError("В копии обнаружены активные сеансы")
            if keep:
                if (stage / "postmaster.pid").exists() or destination.exists():
                    raise RuntimeError("Нельзя переместить восстановленную базу")
                stage.rename(destination)
            return dict(counts)


def run(engine, stop):
    while not stop.is_set():
        try:
            daily(engine)
        except Exception:
            logging.getLogger("openbrand.backup").exception("Daily backup failed")
        stop.wait(900)


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("verify", "restore"))
    parser.add_argument("date", help="YYYY-MM-DD (UTC)")
    args = parser.parse_args()
    print(restore(args.date, keep=args.action == "restore"))
    if args.action == "restore":
        print(LOCAL / f"restored-{args.date}")
