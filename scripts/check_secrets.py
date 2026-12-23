"""Scan publication inputs without printing matching text or credentials."""
import hashlib
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
# Reviewed immutable wheel files: type references and named SQLAlchemy arguments.
WHEEL_FILES = {
    "dns/dnssecalgs/mldsa.py": "f0876697d6fddddccbcf0aa69e4e650e5c57722466c2f13789a4c5ed93386c31",
    "dns/dnssecalgs/eddsa.py": "200970b24d63068b9d8ec79d9efa0447fa9214a0a93adfc5be3f5fdfef6dc7cf",
    "sqlalchemy/ext/mypy/plugin.py": "b254e9caffbf47681ca795258c978fd87f90297ef5268faa83c1539111ec8a7b",
    "sqlalchemy/ext/mypy/decl_class.py": "547a18892566856c74353ad731aedf2e63fe42e30ed7db98bffad785eadc41f1",
    "sqlalchemy/orm/mapped_collection.py": "501dc99823594369345c1d0c1fa4fb6e044fb9e13ba52ae1732163497fe0f0cb",
    "sqlalchemy/orm/unitofwork.py": "c23568fa9401b71f77a786b08e474aa5b7d61b910dcfe93e56da6415e8dc261a",
}
# Exact reviewed lines only: synthetic account fixtures.
REVIEWED = {
    "tests/check_openbrand.py": {
        "a8b18cfc54c0200f0bbd794021d247756abcdb5dbc6a6ac6a64ff8c06ed43a10",
        "433324a5067331aabc7e548aaba51c8278128bf0719699f1626034a77ecd218c",
        "89f1e47dfa6a3d7cb3b287a85beea6fc2520525605bc0d546650c854b2cff494",
    },
}


def check_path(path):
    parts = {p.lower() for p in path.parts}
    if (path.parts[0].lower() in {"imports", "exports"}
            or parts & {".local", ".opencode", ".git", "backups", "native-db",
                 "вход.txt", "settings.toml", "credentials.json", "id_rsa", "id_ed25519"}
            or any(p.startswith(".env") for p in parts)
            or path.suffix.lower() in {".dump", ".key", ".sqlite", ".sqlite3", ".log", ".pfx", ".p12"}):
        sys.exit("Запрещённый файл в составе поставки")


def scan(root, history=False):
    with tempfile.TemporaryDirectory() as tmp:
        report = Path(tmp) / "report.json"
        args = ["gitleaks", "git" if history else "dir", "--redact", "--no-banner", "--ignore-gitleaks-allow",
                "--report-path", report, "--exit-code", "42"]
        if history:
            args.append("--log-opts=--all")
        else:
            prefixes = [str(Path.home())]
            # Upstream wheels embed the generic GitHub runner's home in debug
            # symbols. On hosted runners check the actual private build paths.
            if os.getenv("GITHUB_ACTIONS") == "true" and prefixes[0] in ("/Users/runner", "/home/runner"):
                prefixes = [os.environ["GITHUB_WORKSPACE"], os.environ["RUNNER_TEMP"],
                            str(Path.home() / ".local"), str(Path.home() / ".config")]
            private = [s.encode() for s in prefixes if len(s) > 5]
            for path in root.rglob("*"):
                check_path(path.relative_to(root))
                if path.is_symlink() and not path.resolve().is_relative_to(root):
                    sys.exit("Ссылка за пределы поставки")
                if path.is_file():
                    content = path.read_bytes()
                    if any(prefix in content for prefix in private):
                        sys.exit(f"Локальный путь в файле: {path.relative_to(root)}")
        result = subprocess.run([*args, root], capture_output=True, check=False)
        if result.returncode not in (0, 42) or not report.exists():
            sys.exit("Ошибка Gitleaks")
        findings = json.loads(report.read_text()) or []
        if result.returncode and not findings:
            sys.exit("Не удалось прочитать отчёт Gitleaks")
        blocked = 0
        for item in findings:
            path = Path(item["File"])
            if path.is_absolute():
                path = path.relative_to(root)
            line = item["StartLine"]
            wheel = path.as_posix().partition("/site-packages/")[2]
            if (not history and wheel in WHEEL_FILES and item["RuleID"] == "generic-api-key"
                    and hashlib.sha256((root / path).read_bytes().replace(b"\r\n", b"\n")).hexdigest()
                    == WHEEL_FILES[wheel]):
                continue
            if path.as_posix() in REVIEWED and item["RuleID"] == "generic-api-key" and item["EndLine"] == line:
                content = (subprocess.check_output(["git", "show", f"{item['Commit']}:{path}"], cwd=root)
                           if history else (root / path).read_bytes())
                digest = hashlib.sha256(content.splitlines()[line - 1].strip()).hexdigest()
                if digest in REVIEWED[path.as_posix()]:
                    continue
            print(item["RuleID"], path, line)
            blocked += 1
        if blocked:
            sys.exit("Публикация заблокирована")
        print(f"Gitleaks OK · проверенных исключений: {len(findings)}")


if __name__ == "__main__":
    if len(sys.argv) > 1:
        for name in sys.argv[1:]:
            scan(Path(name).resolve(strict=True))
    else:
        with tempfile.TemporaryDirectory() as tmp:
            stage = Path(tmp).resolve()
            files = subprocess.check_output(
                ["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"], cwd=ROOT)
            for name in filter(None, files.decode().split("\0")):
                check_path(Path(name))
                source = ROOT / name
                if source.is_symlink() or not source.resolve().is_relative_to(ROOT):
                    sys.exit("Проверьте ссылку в исходниках")
                (stage / name).parent.mkdir(parents=True, exist_ok=True)
                (stage / name).write_bytes(source.read_bytes())
            scan(stage)
        if subprocess.check_output(["git", "rev-list", "--all", "--max-count=1"], cwd=ROOT):
            scan(ROOT, history=True)
        else:
            print("Нет коммитов для проверки истории")
