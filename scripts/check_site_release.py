"""Check the exact public release linked by the exported downloads page."""

import hashlib
import json
import re
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import urlopen


ROOT = Path(__file__).resolve().parents[1]
REPO = "NESHTAT/openbrand"
ASSETS = {
    ("macOS", "Apple Silicon"): "OpenBrand-macOS-arm64.dmg",
    ("Linux", "x64"): "OpenBrand-Linux-x64.AppImage",
    ("Windows", "x64"): "OpenBrand-Windows-x64.exe",
}


def check(manifest, release):
    tag = manifest["version"]
    if release["draft"] or release["tag_name"] != tag or release["html_url"] != manifest["notes"]:
        raise ValueError("Ссылка не соответствует опубликованной версии")
    files = {a["name"]: a for a in release["assets"] if a["state"] == "uploaded" and a["size"] > 0}
    expected = {key: files[name]["browser_download_url"] for key, name in ASSETS.items()}
    check_links(manifest, expected, files["SHA256SUMS"]["browser_download_url"])


def check_links(manifest, expected, checksums):
    if len(manifest["files"]) != len(ASSETS):
        raise ValueError("Неполный список платформ")
    links = {(a["system"], a["architecture"]): a["url"] for a in manifest["files"]}
    if links != expected or manifest["checksums"] != checksums:
        raise ValueError("Ссылки на скачивание не совпадают с файлами выпуска")


def check_downloads(manifest, tag):
    """Shared runners can exhaust the anonymous API quota. Verify actual public bytes instead."""
    root = f"https://github.com/{REPO}/releases"
    notes = f"{root}/tag/{tag}"
    base = f"{root}/download/{tag}/"
    if manifest["notes"] != notes:
        raise ValueError("Неверная ссылка на выпуск")
    check_links(manifest, {key: base + name for key, name in ASSETS.items()}, base + "SHA256SUMS")
    with urlopen(notes, timeout=30) as response:
        if response.url != notes:
            raise ValueError("Страница выпуска недоступна")
    with urlopen(base + "SHA256SUMS", timeout=30) as response:
        content = response.read(4097)
        if len(content) > 4096:
            raise ValueError("Слишком большой SHA256SUMS")
        lines = content.decode("ascii").splitlines()
    sums = {}
    for line in lines:
        match = re.fullmatch(r"([0-9a-f]{64})  (\S+)", line)
        if not match or match[2] in sums:
            raise ValueError("Некорректный SHA256SUMS")
        sums[match[2]] = match[1]
    if set(sums) != set(ASSETS.values()):
        raise ValueError("Состав выпуска не совпадает с SHA256SUMS")
    for name in ASSETS.values():
        digest = hashlib.sha256()
        size = 0
        with urlopen(base + name, timeout=60) as response:
            while chunk := response.read(1024 * 1024):
                size += len(chunk)
                digest.update(chunk)
            if not size or digest.hexdigest() != sums[name]:
                raise ValueError(f"Не совпадает SHA-256: {name}")


if __name__ == "__main__":
    page = (ROOT / "dist/pages/index.html").read_text(encoding="utf-8")
    manifest = json.loads(page.split('id="published-release">', 1)[1].split("</script>", 1)[0])
    tag = manifest["version"]
    if not re.fullmatch(r"v\d+\.\d+\.\d+(?:-[a-z]+\.\d+)?", tag):
        raise ValueError("Некорректная версия")
    # Anonymous access: drafts must not pass even on the maintainer's machine.
    try:
        with urlopen(f"https://api.github.com/repos/{REPO}/releases/tags/{tag}", timeout=20) as response:
            check(manifest, json.load(response))
    except HTTPError as error:
        if error.code != 429 and not (error.code == 403 and error.headers.get("X-RateLimit-Remaining") == "0"):
            raise
        print("Лимит GitHub API. Проверяем публичные загрузки по SHA-256.")
        check_downloads(manifest, tag)
    print(tag, "· 3 платформы и SHA256SUMS доступны")
