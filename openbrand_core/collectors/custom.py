import json
import re
from calendar import timegm
from datetime import UTC, datetime
from hashlib import sha256
from io import BytesIO
from urllib.parse import urlsplit

import feedparser

from openbrand_core.collectors.native_feed import decode, prepare_entry
from openbrand_core.collectors.network import UpstreamError


def rss_records(payload, outlet, *, host=None, classify=None, publication_only=False, entry_text=None):
    native = decode("rss", payload)
    if native is None:
        feed = feedparser.parse(BytesIO(payload))
        if not feed.version or feed.bozo:
            raise UpstreamError("Некорректный RSS / Atom")
        entries, language = feed.entries, feed.feed.get("language")
    else:
        entries = [prepare_entry(row) for row in native["items"]]
        language = native.get("language")
    results = []
    for row in entries[:500]:
        stamp = row.get("published_parsed") or row.get("updated_parsed")
        title, link = row.get("title", "").strip(), row.get("link", "")
        if not stamp or not title or not link.startswith(("https://", "http://")):
            continue
        if host:
            try:
                address = urlsplit(link)
            except ValueError:
                continue
            if address.netloc.lower() != host or not address.path.strip("/") or len(link) > 2048:
                continue
        text = entry_text(row) if entry_text else title + " " + re.sub(r"<[^>]*>", " ", row.get("summary", ""))
        matched, region, city = classify(text, outlet) if classify else (None, None, None)
        results.append(
            {
                "external_id": sha256((link if host else row.get("id") or link).encode()).hexdigest(),
                "body": text.strip()[:12000],
                "author_name": (row.get("author") or "")[:300] or None,
                "language": (row.get("language") or language or "")[:80] or None,
                "title": title[:1000],
                "original_url": link,
                "search_text": text[:30000],
                "published": (
                    datetime.fromtimestamp(timegm(stamp), UTC).isoformat()
                    if not publication_only or row.get("published_parsed")
                    else None
                ),
                "monitor_campaign": matched,
                "geo_region": region,
                "city": city,
            }
        )
    if (entries or host) and not results:
        raise UpstreamError("В ленте нет публикаций с датой, ссылкой и заголовком")
    return json.dumps(results, ensure_ascii=False).encode()
