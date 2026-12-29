"""Exercise the copied app's embedded runtime with an empty private database."""
import json
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from urllib.request import Request, urlopen

resources = Path(sys.argv[1]).resolve()
desktop = (resources / "start.py").is_file()
if not desktop:
    resources = resources / "Contents/Resources"
base = "http://127.0.0.1:18740"
cmd = [resources / "runtime/bin/python3.12", "-I", "-B", "-c",
       "import runpy,sys,os;sys.path.insert(0,os.getcwd());runpy.run_path('native.py',run_name='__main__')"]
if desktop:
    python = resources / ("runtime/python.exe" if os.name == "nt" else "runtime/bin/python3.12")
    cmd = [python, "-I", "-B", resources / "start.py", "--desktop-pipe"]
with tempfile.TemporaryDirectory(prefix="OpenBrand test " if desktop else "ob") as tmp:
    data = Path(tmp)
    if sys.platform == "darwin":
        data /= "Проверка длинного пути профиля OpenBrand на русском языке"
        data.mkdir(mode=0o700)
        assert len(os.fsencode(data / "native-db/.s.PGSQL.5432")) >= 104
    env = {"OPENBRAND_DATA_DIR":str(data), "HOME":str(data), "PATH":"/usr/bin:/bin", "LANG":"en_US.UTF-8"}
    if os.name == "nt":
        env.update(SystemRoot=os.environ["SystemRoot"], TEMP=tmp, TMP=tmp, USERPROFILE=tmp,
                   PATH=str(Path(os.environ["SystemRoot"]) / "System32"))
    original = None
    for attempt in range(2):
        with subprocess.Popen(cmd, cwd=resources, env=env, stdin=subprocess.PIPE) as server:
            try:
                for _ in range(300):
                    if server.poll() is not None:
                        raise RuntimeError(f"Boot failed: {server.returncode}")
                    pid = data / "desktop.pid"
                    if pid.exists() and pid.read_text() == str(server.pid):
                        break
                    time.sleep(.1)
                else:
                    raise TimeoutError("Startup")
                with urlopen(base + "/api/v1/health", timeout=15) as response:
                    status = json.load(response)
                    assert status["db"] == "ok" and status["mode"] == "native"
                with urlopen(base + "/projects", timeout=3) as response:
                    assert b"OpenBrand" in response.read()
                login = (data / "Вход.txt").stat()
                assert os.name == "nt" or login.st_mode & 0o077 == 0
                _, email, password = (data / "Вход.txt").read_text(encoding="utf-8").splitlines()
                body = {"email": email.split(": ", 1)[1], "password": password.split(": ", 1)[1]}
                request = Request(base + "/api/v1/auth/login", data=json.dumps(body).encode(),
                                  headers={"Content-Type": "application/json", "Origin": base})
                with urlopen(request, timeout=5) as response:
                    assert response.status == 200 and response.headers.get("Set-Cookie")
                    headers = {"Cookie": response.headers["Set-Cookie"].split(";", 1)[0],
                               "Content-Type": "application/json", "Origin": base}

                def api(path, payload=None):
                    request = Request(base + "/api/v1/" + path, headers=headers,
                                      data=json.dumps(payload).encode() if payload else None)
                    with urlopen(request, timeout=15) as result:
                        return json.load(result)

                headers["X-CSRF-Token"] = api("auth/me")["csrf"]
                projects = "openbrand/projects"
                if not attempt:
                    project_id = api(projects, {"subject": "Вектор 42"})["id"]
                    sample = json.dumps([{"body": "Вектор 42: жалобы на задержку"}, {"body": "Другой магазин"}])
                    api(f"{projects}/{project_id}", {"action": "import", "version": 1, "data": sample})
                project = api(f"{projects}/{project_id}")
                assert project["config"]["subject"] == "Вектор 42"
                assert project["totals"]["mentions"] == project["totals"]["negative"] == 1
                if attempt:
                    assert login.st_ino == original
                else:
                    original = login.st_ino
                assert subprocess.run(cmd, cwd=resources, env=env, timeout=10, check=False).returncode == 78
            except ConnectionResetError:
                server.wait(timeout=5)
                raise
            finally:
                if desktop:
                    server.stdin.close()
                else:
                    server.terminate()
                server.wait(timeout=30)
        assert not (data / "native-db/postmaster.pid").exists()
        assert any((data / "backups").glob("*/database.dump"))
        print("Restart OK" if attempt else "First launch OK")
