"""Подключение к локальной базе на время работы команды."""

import csv
import os
import re
import secrets
import socket
import subprocess
import sys
import tempfile
from contextlib import contextmanager
from pathlib import Path

try:
    import pgserver
except ModuleNotFoundError as error:
    if error.name != "pgserver":
        raise
    pgserver = None  # Проверка URL и построение реестра работают без PostgreSQL.

from openbrand_core.storage.database import get_engine


def grant_owner(path, directory=False):
    """PostgreSQL drops Administrators group privileges on Windows."""
    system = Path(os.environ["SystemRoot"]) / "System32"
    output = subprocess.check_output(
        [system / "whoami.exe", "/user", "/fo", "csv", "/nh"],
        creationflags=subprocess.CREATE_NO_WINDOW,
    )
    sid = next(csv.reader(output.decode("ascii", errors="replace").splitlines()))[-1]
    if not re.fullmatch(r"S-1-(?:\d+-)+\d+", sid):
        raise RuntimeError("Не удалось определить владельца локальной базы")
    access = "(OI)(CI)F" if directory else "F"
    subprocess.run(
        [system / "icacls.exe", path, "/grant:r", f"*{sid}:{access}", "/q"],
        stdout=subprocess.DEVNULL, check=True, creationflags=subprocess.CREATE_NO_WINDOW,
    )


@contextmanager
def desktop_server(data):
    """Avoid pgserver's trust authentication on TCP and shell parsing of user paths."""
    tools = Path(pgserver.__file__).parent / "pginstall/bin"
    password = data.parent / (data.name + ".key")

    def run(tool, *args):
        executable = tools / (tool + (".exe" if os.name == "nt" else ""))
        subprocess.run([executable, "-D", data, *args], check=True, stdin=subprocess.DEVNULL,
                       creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))

    if not (data / "PG_VERSION").exists():
        if not password.exists():
            with password.open("x", encoding="ascii") as file:
                file.write(secrets.token_hex(32))
        if os.name == "nt":
            grant_owner(data, directory=True)
            grant_owner(password)
        run("initdb", "-U", "postgres", "--auth=scram-sha-256", "--encoding=UTF8",
            "--locale=C", "--pwfile", password)
        with (data / "postgresql.conf").open("a", encoding="ascii") as config:
            config.write("\nunix_socket_directories = ''\n")
    secret = password.read_text(encoding="ascii").strip()
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    run("pg_ctl", "-l", data / "postgres.log", "-o", f"-h 127.0.0.1 -p {port}", "-w", "start")
    try:
        yield f"postgresql+psycopg://postgres:{secret}@127.0.0.1:{port}/postgres"
    finally:
        run("pg_ctl", "-m", "fast", "-w", "stop")


@contextmanager
def server_url(data):
    if sys.platform in ("win32", "linux"):
        with desktop_server(data) as url:
            yield url
        return
    data = data.resolve()
    # Darwin's sockaddr_un.sun_path has 104 bytes including the trailing NUL.
    # pgserver's default fallback can be under the same long home directory.
    runtime = None
    if sys.platform == "darwin" and len(os.fsencode(data / ".s.PGSQL.5432")) >= 104:
        # Only the socket goes here. Keep the existing database and pgserver lock.
        runtime = Path(tempfile.mkdtemp(prefix="ob-", dir="/tmp"))

        class ShortSocketServer(pgserver.PostgresServer):
            runtime_path = runtime

    try:
        server = ShortSocketServer(data) if runtime else pgserver.get_server(data)
        try:
            yield server.get_uri().replace("postgresql:", "postgresql+psycopg:")
        finally:
            server.cleanup()
    finally:
        if runtime:
            # A second local process may still be using the same server.
            for directory in [*runtime.iterdir(), runtime]:
                if directory.is_dir() and not any(directory.iterdir()):
                    directory.rmdir()


@contextmanager
def local_db(data=Path(".local/media-db")):
    if pgserver is None:
        raise SystemExit("Для локальной базы запустите uv run --with pgserver==0.1.4 …")
    data.mkdir(mode=0o700, parents=True, exist_ok=True)
    previous = os.environ.get("DATABASE_URL")
    with server_url(data) as url:
        os.environ["DATABASE_URL"] = url
        try:
            engine = get_engine()
            try:
                yield engine
            finally:
                engine.dispose()
        finally:
            if previous is None:
                os.environ.pop("DATABASE_URL", None)
            else:
                os.environ["DATABASE_URL"] = previous
