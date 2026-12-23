"""Cross-package locked Windows x64 and Linux x64 desktop candidates."""
import hashlib
import shutil
import subprocess
import sys
import tempfile
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
OUT = ROOT / "dist"
sys.path.insert(0, str(ROOT / "scripts"))
from pages import export
from runtime_paths import relocate

RUNTIME_SHA = "617aa77314d57c8b8e4fae9c3f0b35af7b30d5529cb69e98f64f92510ed98a46"


def run(*args):
    subprocess.run(args, cwd=ROOT, check=True)


def payload(stage, windows):
    version = "cpython-3.12.16-" + ("windows-x86_64-none" if windows else "linux-x86_64-gnu")
    cache = stage.parent / "python"
    run("uv", "python", "install", "--no-bin", "--install-dir", cache, version)
    base = cache / version
    runtime = stage / "runtime"
    runtime.mkdir(parents=True)
    ignore = shutil.ignore_patterns("__pycache__", "site-packages", "ensurepip", "pkgconfig", "*.pyc")
    if windows:
        for name in ("Lib", "DLLs", "tcl"):
            shutil.copytree(base / name, runtime / name, ignore=ignore)
        for name in ("python.exe", "pythonw.exe", "LICENSE.txt", "python312.dll", "python3.dll",
                     "vcruntime140.dll", "vcruntime140_1.dll"):
            shutil.copyfile(base / name, runtime / name)
        packages = runtime / "Lib/site-packages"
    else:
        (runtime / "bin").mkdir()
        shutil.copy2(base / "bin/python3.12", runtime / "bin/python3.12")
        shutil.copytree(base / "lib", runtime / "lib", ignore=ignore, symlinks=True)
        relocate(runtime, base)
        packages = runtime / "lib/python3.12/site-packages"
    requirements = stage.parent / "requirements.txt"
    run("uv", "export", "--locked",
        "--no-emit-project", "--quiet", "-o", requirements)
    run("uv", "pip", "install", "--require-hashes", "--only-binary", ":all:", "--link-mode", "copy",
        "--target", packages, "--python-version", "3.12", "--python-platform",
        "x86_64-pc-windows-msvc" if windows else "x86_64-manylinux_2_28", "-r", requirements, "--quiet")
    for name in ("bin", "Scripts"):
        shutil.rmtree(packages / name, ignore_errors=True)
    for source in (HERE / "launcher.py", HERE / "start.py"):
        shutil.copyfile(source, stage / source.name)
    export(stage, desktop=True)
    if not windows:
        for name in ("AppRun", "OpenBrand.desktop"):
            shutil.copyfile(HERE / name, stage / name)
        (stage / "AppRun").chmod(0o755)
        shutil.copyfile(stage / "frontend/dist/app/dish.svg", stage / "OpenBrand.svg")
        (stage / ".DirIcon").symlink_to("OpenBrand.svg")
    run(sys.executable, ROOT / "scripts/check_secrets.py", stage)


def build(target):
    with tempfile.TemporaryDirectory(dir=OUT) as tmp:
        work = Path(tmp)
        stage = work / "OpenBrand"
        payload(stage, target == "windows")
        if target == "windows":
            result = work / "OpenBrand-Windows-x64.exe"
            remove = work / "remove.nsh"
            with remove.open("w", encoding="utf-8-sig") as file:
                for path in sorted(stage.rglob("*"), reverse=True):
                    name = str(path.relative_to(stage)).replace("/", "\\").replace("$", "$$")
                    command = "RMDir" if path.is_dir() else "Delete"
                    file.write(f'{command} "$INSTDIR\\{name}"\n')
            run("makensis", "-V2", f"-DOUTPUT={result}", f"-DPAYLOAD={stage}",
                f"-DREMOVE={remove}", HERE / "setup.nsi")
        else:
            result = work / "OpenBrand-Linux-x64.AppImage"
            url = "https://github.com/AppImage/type2-runtime/releases/download/continuous/runtime-x86_64"
            with urllib.request.urlopen(url, timeout=40) as response:
                runtime = response.read()
            if hashlib.sha256(runtime).hexdigest() != RUNTIME_SHA:
                sys.exit("Проверьте новую версию AppImage runtime")
            image = work / "payload.squashfs"
            run("mksquashfs", stage, image, "-noappend", "-all-root", "-no-xattrs", "-no-progress", "-comp", "gzip")
            with result.open("wb") as file, image.open("rb") as source:
                file.write(runtime)
                shutil.copyfileobj(source, file)
            result.chmod(0o755)
        result.replace(OUT / result.name)


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True)
    run("npm", "--prefix", "frontend", "run", "build", "--", "--logLevel", "error")
    for target in ("linux", "windows"):
        build(target)
