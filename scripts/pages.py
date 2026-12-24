"""Export the standalone demo only; relative URLs also work under a Pages project path."""
import json
import re
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / "frontend/public"


def bilingual(site):
    """Localize complete text nodes, attributes and literals; share the original images and fonts."""
    catalog = json.loads((ROOT / "scripts/site_en.json").read_text(encoding="utf-8"))
    en = site / "en"
    en.mkdir()
    base = "https://openbrand.neshtat.ru/"
    alternatives = (f'<link rel="alternate" hreflang="ru" href="{base}">\n'
                    f'  <link rel="alternate" hreflang="en" href="{base}en/">')
    for path in site.iterdir():
        if path.suffix not in (".html", ".js", ".css"):
            continue
        text = path.read_text(encoding="utf-8")
        if path.suffix == ".html":
            text = text.replace("</head>", f"  {alternatives}\n</head>")
            text = text.replace('<button id="theme"', '<a id="language" href="en/" lang="en" hreflang="en" aria-label="English">EN</a>\n    <button id="theme"')
            path.write_text(text, encoding="utf-8")
            text = text.replace('<html lang="ru">', '<html lang="en">')
            text = text.replace('href="en/" lang="en" hreflang="en" aria-label="English">EN',
                                'href="../" lang="en" hreflang="ru" aria-label="Russian">RU')
            text = text.replace('https://neshtat.ru/ru/', 'https://neshtat.ru/en/')
            text = text.replace(f'canonical" href="{base}"', f'canonical" href="{base}en/"')
            text = text.replace(f'og:url" content="{base}"', f'og:url" content="{base}en/"')
            text = text.replace('src="marks/', 'src="../marks/').replace('src="neshtat.svg"', 'src="../neshtat.svg"')
            text = text.replace('src="antenna.webp"', 'src="../antenna.webp"').replace('href="./marks/', 'href="../marks/')
            pattern = r'"[^"\n]*"|(?<=>)[^<>\n]+(?=<|\n)'
        elif path.suffix == ".js":
            text = text.replace('`./${id}-', '`../${id}-').replace('href="./warehouse.svg"', 'href="../warehouse.svg"')
            pattern = r'"(?:\\.|[^"\\\n])*"|`[^`]*`'
        else:
            text = text.replace("url(./", "url(../").replace("url(grain.webp)", "url(../grain.webp)")
            text = text.replace("url(warehouse.svg)", "url(../warehouse.svg)")
            pattern = r'"[^"\n]*"'

        def translate(match):
            token = match.group()
            if not re.search("[А-Яа-яЁё]", token):
                return token
            key = (token[1:-1] if token[0] in '"`' else token).strip()
            value = catalog[key]
            if re.findall(r"\$\{[^}]*}", key) != re.findall(r"\$\{[^}]*}", value):
                raise ValueError(f"Changed placeholders in {key}")
            return token.replace(key, value)

        localized = re.sub(pattern, translate, text)
        if re.search("[А-Яа-яЁё]", localized):
            raise ValueError(f"Untranslated text in {path.name}")
        (en / path.name).write_text(localized, encoding="utf-8")


def notices(target):
    packages = json.loads((ROOT / "frontend/package-lock.json").read_text())["packages"]
    with (target / "THIRD-PARTY-NOTICES.txt").open("w", encoding="utf-8") as file:
        file.write((ROOT / "THIRD_PARTY.md").read_text(encoding="utf-8"))
        for name, metadata in packages.items():
            if not name or metadata.get("dev"):
                continue
            directory = ROOT / "frontend" / name
            if not directory.resolve().is_relative_to(ROOT / "frontend/node_modules"):
                raise ValueError(name)
            for path in sorted(directory.iterdir()):
                if path.name.lower() in {"license", "license.md", "license.txt", "notice", "copyrightnotice.txt"}:
                    file.write(f"\n\n{name.removeprefix('node_modules/')} {metadata['version']} · {path.name}\n\n")
                    file.write(path.read_text(encoding="utf-8"))


def export(target, desktop=False):
    if desktop:
        notices(target)
        files = [Path(name) for name in ("native.py", "backup.py", "assets/fonts/LICENSE", "assets/fonts/DejaVuSans.ttf")]
        for folder in ("apps/api", "openbrand_core", "migrations/versions"):
            files.extend(p.relative_to(ROOT) for p in (ROOT / folder).rglob("*.py")
                         if not p.is_relative_to(ROOT / "openbrand_core/ui"))
        for name in files:
            (target / name).parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(ROOT / name, target / name)
        target = target / "frontend/dist"
        for name in ("index.html", "identity.css", "openbrand.svg", "app/dish.svg", "app/dish-white.svg", "app/antenna.webp"):
            (target / name).parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(ROOT / "frontend/dist" / name, target / name)
        shutil.copytree(ROOT / "frontend/dist/assets", target / "assets")
    site = target / "site" if desktop else target
    names = ["index.html", "start.css", "signal.css", "brief.css", "editions.css", "dossier.css",
             "explorer.css", "study.css", "plates.css", "blueprint.css", "start.js", "brief.js",
             "editions.js", "companies.js", "plates.js", "study.js", "explorer.js", "marks/dish-white.svg",
             "marks/dish.svg", "marks/github.svg", "neshtat.svg", "antenna.webp", "grain.webp", "warehouse.svg"]
    names.extend(f"{screen}-{width}-{theme}.png" for screen in ("overview", "mentions", "sources")
                 for width in (390, 1440) for theme in ("light", "dark"))
    for name in names:
        source = PUBLIC / "site" / name
        dest = site / name
        dest.parent.mkdir(parents=True, exist_ok=True)
        if source.is_symlink():
            raise ValueError(name)
        if not desktop and source.suffix in (".html", ".css", ".js"):
            dest.write_text(source.read_text().replace("/site/", "./").replace("/fonts/", "./fonts/"))
        else:
            shutil.copyfile(source, dest)
    fonts = target / "fonts"
    fonts.mkdir()
    for name in ("Geist-LICENSE", "GeistMono-LICENSE", "Inter-LICENSE.txt",
                 "geist-latin.woff2", "geist-cyrillic.woff2", "geist-mono-latin.woff2",
                 "geist-mono-cyrillic.woff2", "inter-latin.woff2", "inter-cyrillic.woff2"):
        shutil.copyfile(PUBLIC / "fonts" / name, fonts / name)


if __name__ == "__main__":
    out = ROOT / "dist/pages"
    if out.exists():
        shutil.rmtree(out)
    export(out)
    bilingual(out)
