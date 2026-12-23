"""Undo uv's machine-specific prefix in a private copy of standalone Python."""
from pathlib import Path


def relocate(runtime: Path, base: Path):
    config, = (runtime / "lib/python3.12").glob("_sysconfigdata_*.py")
    text = config.read_text(encoding="utf-8")
    for path in (base, base.resolve()):
        text = text.replace(str(path), "@OPENBRAND_RUNTIME@")
    text += """
import sys
build_time_vars = {
    key: value.replace("@OPENBRAND_RUNTIME@", sys.base_prefix) if isinstance(value, str) else value
    for key, value in build_time_vars.items()
}
"""
    config.write_text(text, encoding="utf-8")
