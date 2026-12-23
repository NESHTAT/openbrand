"""Check the exact public release linked by the exported downloads page."""

import json
import re
from pathlib import Path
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
    if len(manifest["files"]) != len(ASSETS):
        raise ValueError("Неполный список платформ")
    links = {(a["system"], a["architecture"]): a["url"] for a in manifest["files"]}
    expected = {key: files[name]["browser_download_url"] for key, name in ASSETS.items()}
    if links != expected or manifest["checksums"] != files["SHA256SUMS"]["browser_download_url"]:
        raise ValueError("Ссылки на скачивание не совпадают с файлами выпуска")


if __name__ == "__main__":
    page = (ROOT / "dist/pages/index.html").read_text(encoding="utf-8")
    manifest = json.loads(page.split('id="published-release">', 1)[1].split("</script>", 1)[0])
    tag = manifest["version"]
    if not re.fullmatch(r"v\d+\.\d+\.\d+(?:-[a-z]+\.\d+)?", tag):
        raise ValueError("Некорректная версия")
    # Anonymous access: drafts must not pass even on the maintainer's machine.
    with urlopen(f"https://api.github.com/repos/{REPO}/releases/tags/{tag}", timeout=20) as response:
        check(manifest, json.load(response))
    print(tag, "· 3 платформы и SHA256SUMS доступны")
