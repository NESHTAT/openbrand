"""Build a private, offline drag-to-install image from a managed CPython 3.12."""
import platform
import plistlib
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "dist"
MAC = ROOT / "apps/macos"
sys.path.insert(0, str(ROOT / "scripts"))
from pages import export
from runtime_paths import relocate


def run(*args):
    subprocess.run(args, cwd=ROOT, check=True)


def bundle(app):
    contents = app / "Contents"
    resources = contents / "Resources"
    binary = contents / "MacOS/OpenBrand"
    binary.parent.mkdir(parents=True)
    resources.mkdir()
    (contents / "Info.plist").write_bytes(plistlib.dumps({
        "CFBundleIdentifier": "local.openbrand.desktop",
        "CFBundleShortVersionString": "0.1.0", "CFBundleVersion": "10",
        "CFBundleName": "OpenBrand", "CFBundleExecutable": "OpenBrand",
        "CFBundlePackageType": "APPL", "CFBundleIconFile": "OpenBrand.icns",
        "CFBundleDevelopmentRegion": "ru", "LSUIElement": True,
        "NSHighResolutionCapable": True,
    }))
    run("swiftc", "-O", "-parse-as-library", MAC / "Desktop.swift", "-o", binary)
    icons = app.parent.parent / "OpenBrand.iconset"
    icons.mkdir()
    run("swift", MAC / "Icon.swift", ROOT / "frontend/public/site/marks/dish-white.svg", icons)
    run("iconutil", "-c", "icns", icons, "-o", resources / "OpenBrand.icns")

    base = Path(sys.base_prefix)
    runtime = resources / "runtime"
    (runtime / "bin").mkdir(parents=True)
    shutil.copy2(base / "bin/python3.12", runtime / "bin/python3.12")
    shutil.copytree(base / "lib", runtime / "lib", symlinks=True,
                    ignore=shutil.ignore_patterns("site-packages", "__pycache__", "pkgconfig", "ensurepip"))
    relocate(runtime, base)
    library = runtime / "lib/libpython3.12.dylib"
    run("install_name_tool", "-id", "@rpath/libpython3.12.dylib", library)
    run("codesign", "--force", "--sign", "-", library)
    requirements = app.parent.parent / "packages.txt"
    run("uv", "export", "--offline", "--locked",
        "--no-emit-project", "--quiet", "-o", requirements)
    packages = runtime / "lib/python3.12/site-packages"
    run("uv", "pip", "install", "--require-hashes", "--link-mode", "copy",
        "--target", packages, "--python", sys.executable, "-r", requirements, "--quiet")
    shutil.rmtree(packages / "bin", ignore_errors=True)
    export(resources, desktop=True)
    run(sys.executable, ROOT / "scripts/check_secrets.py", resources)
    run("codesign", "--force", "--sign", "-", app)
    run("codesign", "--verify", "--strict", app)


if __name__ == "__main__":
    if sys.platform != "darwin" or platform.machine() != "arm64" or sys.version_info[:2] != (3, 12):
        sys.exit("Нужны macOS Apple Silicon и управляемый uv Python 3.12.")
    if not (Path(sys.base_prefix) / "lib/libpython3.12.dylib").is_file():
        sys.exit("Используйте управляемый uv Python 3.12.")
    run("npm", "--prefix", "frontend", "run", "build", "--", "--logLevel", "error")
    OUT.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=OUT) as tmp:
        stage = Path(tmp) / "image"
        bundle(stage / "OpenBrand.app")
        (stage / "Applications").symlink_to("/Applications")
        image = Path(tmp) / "OpenBrand-macOS-arm64.dmg"
        run("hdiutil", "create", "-volname", "OpenBrand", "-srcfolder", stage, "-format", "UDZO", image)
        run("hdiutil", "verify", image)
        image.replace(OUT / image.name)
