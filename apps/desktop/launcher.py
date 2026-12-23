"""Local control window for the Windows and Linux packages."""
import json
import os
import subprocess
import time
import tkinter as tk
import webbrowser
from pathlib import Path
from tkinter import ttk
from urllib.request import ProxyHandler, build_opener

ROOT = Path(__file__).resolve().parent
WINDOWS = os.name == "nt"
DATA = (Path(os.environ["LOCALAPPDATA"]) / "OpenBrand" if WINDOWS
        else Path(os.environ.get("XDG_DATA_HOME") or Path.home() / ".local/share") / "openbrand")
BASE = "http://127.0.0.1:18740"
LOGIN = DATA / "Вход.txt"


def reveal(path):
    if WINDOWS:
        os.startfile(path)
    else:
        subprocess.Popen(["xdg-open", path])


def launch():
    os.umask(0o077)
    window = tk.Tk()
    window.title("OpenBrand")
    frame = ttk.Frame(window, padding=24)
    frame.pack(fill="both", expand=True)
    ttk.Label(frame, text="OpenBrand", font=("TkDefaultFont", 20, "bold")).pack(anchor="w")
    message = tk.StringVar(value="Запускаем локальную базу. Проекты откроются в браузере.")
    ttk.Label(frame, textvariable=message, wraplength=310, justify="left").pack(anchor="w", pady=16)

    def button(title, command):
        item = ttk.Button(frame, text=title, command=command, padding=8)
        item.pack(fill="x", pady=3)
        return item

    projects = button("Открыть проекты", lambda: webbrowser.open(BASE + "/projects"))
    login = button("Данные первого входа", lambda: reveal(LOGIN))
    projects.state(["disabled"])
    login.state(["disabled"])
    folder = button("Папка данных", lambda: reveal(DATA))
    server = None
    ready = False
    stopping = False

    def close():
        nonlocal stopping
        if server is None or server.poll() is not None:
            window.destroy()
        elif not stopping:
            stopping = True
            message.set("Останавливаем сбор и закрываем базу данных…")
            for item in (projects, login, leave):
                item.state(["disabled"])
            server.stdin.close()

    leave = button("Завершить OpenBrand", close)
    window.protocol("WM_DELETE_WINDOW", close)
    first = not LOGIN.exists()
    try:
        DATA.mkdir(mode=0o700, parents=True, exist_ok=True)
        env = {k: os.environ[k] for k in ("PATH", "SystemRoot", "SYSTEMROOT", "HOME", "USERPROFILE",
               "LOCALAPPDATA", "APPDATA", "TEMP", "TMP", "LANG", "LD_LIBRARY_PATH") if k in os.environ}
        env["OPENBRAND_DATA_DIR"] = str(DATA)
        python = ROOT / ("runtime/python.exe" if WINDOWS else "runtime/bin/python3.12")
        with (DATA / f"startup-{os.getpid()}.log").open("wb") as log:
            server = subprocess.Popen([python, "-I", "-B", ROOT / "start.py", "--desktop-pipe"],
                                      cwd=ROOT, env=env, stdin=subprocess.PIPE, stdout=log,
                                      stderr=log, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    except OSError:
        message.set("Не удалось запустить OpenBrand. Проверьте права на запись в папку данных.")
        if not DATA.exists():
            folder.state(["disabled"])
        window.mainloop()
        return
    client = build_opener(ProxyHandler({}))
    started = time.monotonic()

    def check():
        nonlocal ready
        code = server.poll()
        if code is not None:
            if stopping:
                window.destroy()
                return
            projects.state(["disabled"])
            login.state(["disabled"])
            message.set("Порт 18740 занят. Закройте другую копию приложения или просмотр сайта."
                        if code == 78 else f"Сервер остановился. Откройте startup-{os.getpid()}.log в папке данных.")
            return
        if not ready and not stopping:
            try:
                if (DATA / "desktop.pid").read_text() == str(server.pid):
                    with client.open(BASE + "/api/v1/health", timeout=.35) as response:
                        result = json.load(response)
                    ready = result.get("mode") == "native" and result.get("db") == "ok"
            except (OSError, ValueError):
                pass
            if ready:
                message.set("Откройте данные первого входа и смените пароль в профиле. Оставьте это окно открытым для сбора."
                            if first else "Сбор активен, пока это окно открыто. Его можно свернуть.")
                projects.state(["!disabled"])
                if LOGIN.exists():
                    login.state(["!disabled"])
                (login if first else projects).focus_set()
                projects.invoke()
            elif time.monotonic() - started > 60:
                message.set("Запуск занимает больше минуты. Проверьте журнал в папке данных.")
        window.after(400, check)

    window.after(200, check)
    window.mainloop()


if __name__ == "__main__":
    launch()
