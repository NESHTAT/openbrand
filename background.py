"""Start or stop a session-local launchd job. No login item or system install."""
import os
import subprocess
import sys
import time
from pathlib import Path
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parent
os.chdir(ROOT)
label = "local.openbrand.monitor"
menu_label = "local.openbrand.menubar"
url = "http://127.0.0.1:18740"
log = ROOT / ".local/native.log"


def start_menu():
    source = ROOT / "apps/macos/MenuBar.swift"
    binary = ROOT / ".local/OpenBrandMenu"
    if not binary.exists() or binary.stat().st_mtime < source.stat().st_mtime:
        if subprocess.run(["xcode-select", "-p"], capture_output=True, check=False).returncode:
            print("Для меню macOS нужны Command Line Tools.", file=sys.stderr)
            return
        subprocess.run(["xcrun", "swiftc", "-parse-as-library", str(source), "-o", str(binary)], check=True)
        subprocess.run(["launchctl", "remove", menu_label], capture_output=True, check=False)
    if subprocess.run(["launchctl", "list", menu_label], capture_output=True, check=False).returncode:
        subprocess.run(["launchctl", "submit", "-l", menu_label, "-e", str(ROOT / ".local/menu.log"),
                        "--", str(binary), str(ROOT)], check=True)


if "--stop" in sys.argv:
    subprocess.run(["launchctl", "remove", menu_label], capture_output=True, check=False)
    subprocess.run(["launchctl", "remove", label], check=True)
    sys.exit()

log.parent.mkdir(mode=0o700, exist_ok=True)
if not (ROOT / ".venv/bin/python").exists():
    subprocess.run(["uv", "sync", "--locked"], check=True)
if not (ROOT / "frontend/dist/index.html").exists():
    subprocess.run(["npm", "--prefix", "frontend", "ci"], check=True)
    subprocess.run(["npm", "--prefix", "frontend", "run", "build"], check=True)
if subprocess.run(["launchctl", "list", label], capture_output=True, check=False).returncode:
    subprocess.run(["launchctl", "submit", "-l", label, "-o", str(log), "-e", str(log),
                    "--", str(ROOT / ".venv/bin/python"), str(ROOT / "native.py")], check=True)
for _ in range(60):
    try:
        with urlopen(url + "/api/v1/health", timeout=1) as response:
            if b'"native"' in response.read():
                try:
                    start_menu()
                except (OSError, subprocess.CalledProcessError) as exc:
                    print(f"Не удалось запустить меню macOS: {exc}", file=sys.stderr)
                print(url + "/projects")
                break
    except OSError:
        pass
    time.sleep(0.25)
else:
    raise SystemExit(f"Сервер не запустился. Проверьте порт 18740 и {log}")
