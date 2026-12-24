"""Optional local feed decoder. Only the operator can select the executable."""

import json
import os
import subprocess
from pathlib import Path

from feedparser.datetimes import _parse_date

from openbrand_core.collectors.network import UpstreamError


def decode(kind, payload):
    executable = os.getenv("OB_FEED_PARSER")
    if not executable:
        return None
    if not Path(executable).is_absolute() or len(payload) > 500_000:
        raise ValueError("Проверьте путь OB_FEED_PARSER и размер документа")
    try:
        result = subprocess.run(
            [executable, kind], input=payload, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
            timeout=5, check=True, env={k: os.environ[k] for k in ("SystemRoot",) if k in os.environ},
        )
        feed = json.loads(result.stdout)
    except (OSError, subprocess.SubprocessError, ValueError) as exc:
        raise UpstreamError("Не удалось разобрать документ парсером Rust") from exc
    if not isinstance(feed, dict) or not isinstance(feed.get("items"), list):
        raise UpstreamError("Некорректный ответ парсера Rust")
    return feed


def prepare_entry(row):
    # Keep date handling and the distinction between publication and update
    # identical to the feedparser-backed path.
    row["title_detail"] = row.get("title_detail") or {}
    row["title"] = row["title_detail"].get("value", "")
    row["summary_detail"] = row.get("summary_detail") or {}
    row["content"] = [part for part in row["content"] if part]
    for key in ("published", "updated"):
        row[key + "_parsed"] = _parse_date(row[key]) if row[key] else None
    return row
