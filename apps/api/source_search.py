"""Bounded link discovery. Candidate links are evidence, not fetch permissions."""

import os
import re
from collections import Counter
from datetime import UTC, datetime
from http.client import HTTPException
from math import ceil
from time import monotonic
from urllib.parse import urlsplit

from lxml.etree import LxmlError

from openbrand_core.collectors.network import UpstreamError, validated
from openbrand_core.collectors.openbrand import records, suggestions
from openbrand_core.search.strategy import Source, evaluate_record, fingerprint

from .discovery import candidates
from .reprints import Reprints
from .source_batch import ordered_reads

_ERRORS = (ValueError, OSError, HTTPException, LxmlError, UpstreamError, RecursionError, OverflowError)


def reason(exc):
    # Never echo URLs, parser input or upstream exception messages to clients.
    if isinstance(exc, TimeoutError):
        return "timeout"
    if str(exc) == "robots policy":
        return "robots_policy"
    if str(exc) in ("Адрес не разрешён", "Непубличный адрес"):
        return "host_policy"
    if str(exc) in ("HTTP 401", "HTTP 403"):
        return "restricted"
    if str(exc) == "HTTP 429":
        return "rate_limited"
    if str(exc).startswith("HTTP ") or isinstance(exc, (OSError, HTTPException, UpstreamError)):
        return "upstream"
    return "invalid_response"


def review_step(source):
    if source.kind == "http" and urlsplit(source.url).hostname in ("vk.com", "t.me"):
        return "public_export" if urlsplit(source.url).hostname == "t.me" else "provider_or_import"
    if source.auth_required:
        return "restricted"
    try:
        validated(source.url)
    except ValueError:
        return "host_policy"
    return "review"


def source_candidates(facts, configured):
    """Translate fresh Wikidata values into reviewable leads without fetching them."""
    seen = {s.url for s in configured}
    leads = []
    for fact in facts:
        field, value = fact["field"], fact["value"]
        kind, channel = "http", "official"
        if field == "Веб-лента":
            url = value
            kind = "jsonfeed" if url.partition("?")[0].lower().endswith(".json") else "rss"
        elif field == "Официальный блог":
            url = value
        elif field == "YouTube" and re.fullmatch(r"UC[A-Za-z0-9_-]{22}", value):
            url = f"https://www.youtube.com/feeds/videos.xml?channel_id={value}"
            kind, channel = "rss", "social"
        elif field == "Telegram" and re.fullmatch(r"[a-zA-Z][a-zA-Z0-9_]{4,31}", value):
            url = f"https://t.me/{value.lower()}"
            kind, channel = None, "social"
        elif field == "VK" and re.fullmatch(r"[a-zA-Z0-9_][a-zA-Z0-9_.]{1,63}", value):
            url = f"https://vk.com/{value.lower()}"
            kind, channel = None, "social"
        else:
            continue
        if url in seen:
            continue
        try:
            source = Source(url=url, kind=kind or "http", channel=channel, topic=field)
            host = urlsplit(url).hostname
            if not re.fullmatch(r"[a-z0-9.-]+\.[a-z]{2,63}", host) or host.endswith((".local", ".localhost")):
                continue
        except ValueError:
            continue
        seen.add(url)
        step = review_step(source)
        leads.append({
            "url": url, "label": field, "origin": fact["url"], "fetched": fact["fetched"],
            "next_step": step, "source": source.model_dump() if step in ("review", "host_policy") else None,
        })
    return leads


def search_sources(p, *, facts=(), read_page=None, preview=False):
    deadline = monotonic() + 20
    sources = {s.url: s for s in p.sources}
    capacity = len(sources) + 10 if preview else 10
    evidence = {}
    checks = []

    def add(source, method, origin):
        if source.url not in sources and len(sources) >= capacity:
            return
        sources.setdefault(source.url, source)
        refs = evidence.setdefault(source.url, [])
        if not any(r["origin"] == origin and r["method"] == method for r in refs):
            refs.append({"origin": origin, "method": method, "found_at": datetime.now(UTC).isoformat()})

    for entry in suggestions(p, facts, directory=False):
        origin = next(f["url"] for f in facts if f["field"] == "Сайт" and f["value"] == entry["url"])
        add(Source.model_validate(entry), "wikidata", origin)

    template = os.getenv("OB_SEARCH_RSS_URL")
    if template and len(sources) < capacity:
        try:
            validated(template)
            search = Source(kind="search_rss", url=template, topic="Поиск публикаций по запросам проекта")
        except ValueError as exc:
            checks.append({"kind": "search_rss", "status": "error", "reason": reason(exc)})
        else:
            add(search, "operator_template", None)

    if os.getenv("OB_DIRECTORY_URL") and len(sources) < capacity:
        try:
            entries = suggestions(p, [])
        except _ERRORS as exc:
            checks.append({"kind": "directory", "status": "error", "reason": reason(exc)})
        else:
            checks.append({"kind": "directory", "status": "ok", "count": len(entries)})
            for entry in entries:
                add(Source.model_validate(entry), "directory", None)

    if read_page:
        pages = {s.url: s for s in p.sources if s.kind == "http" and s.approved and not s.auth_required}
        for index, site in enumerate(pages.values()):
            check = {"kind": "page", "url": site.url}
            checks.append(check)
            if index >= 3 or monotonic() >= deadline or len(sources) >= capacity:
                check["status"] = "limit"
                continue
            seen = set()
            try:
                page = read_page(site.url, 500000)
                for url, method in candidates(page, site.url):
                    if len(sources) >= capacity:
                        break
                    kind = (
                        "jsonfeed"
                        if method.startswith("JSON Feed")
                        else "rss"
                        if method.startswith("RSS")
                        else "http"
                    )
                    section = method.startswith("Раздел")
                    try:
                        candidate = Source(
                            url=url,
                            kind=kind,
                            channel=site.channel if kind != "http" or section else "social",
                            topic=site.topic,
                            geography=site.geography,
                            restrictions=method,
                        )
                    except ValueError:
                        continue
                    seen.add(url)
                    evidence_kind = "feed_link" if kind != "http" else "social_link"
                    add(candidate, "news_section" if section else evidence_kind, site.url)
                check.update(status="ok", count=len(seen))
            except _ERRORS as exc:
                check.update(status="error", reason=reason(exc))
    return {"sources": list(sources.values()), "evidence": evidence, "checks": checks}


def evaluate_sources(p):
    """Compare bounded samples without inserting runs, publications or notifications."""
    deadline = monotonic() + 35
    results = []
    eligible = {}
    for slot, source in enumerate(p.sources):
        result = {"slot": slot, "url": source.url, "kind": source.kind, "match_rate": None}
        results.append(result)
        if source.kind == "file":
            result.update(status="skipped", reason="file")
        elif source.auth_required:
            result.update(status="skipped", reason="restricted")
        elif not source.approved:
            result.update(status="skipped", reason="unapproved")
        elif source.url in eligible:
            result.update(status="skipped", reason="duplicate_source")
        else:
            eligible[source.url] = slot

    matches = {}
    reprints = Reprints()
    remaining = p.budget
    # Reserve a share for later sources even when the first feed is very large.
    sources = [(slot, p.sources[slot]) for slot in eligible.values()]
    reads = ordered_reads(sources, lambda _, source: records(source, p, []), deadline, budget=lambda: remaining)
    for i, (slot, _, job) in enumerate(reads):
        result = results[slot]
        quota = min(30, ceil(remaining / (len(eligible) - i)))
        if job is None or not quota or monotonic() >= deadline:
            result.update(status="skipped", reason="limit")
            continue
        try:
            data = job.result()
        except _ERRORS as exc:
            result.update(status="error", reason=reason(exc))
            continue
        seen, hits, rejected, examples = set(), set(), Counter(), []
        duplicates = 0
        for item in data:
            if len(seen) >= quota or monotonic() >= deadline:
                break
            key = fingerprint(item["body"])
            if key in seen:
                duplicates += 1
                continue
            seen.add(key)
            decision = evaluate_record(p, item)
            if decision["reason"] != "matched":
                rejected[decision["reason"]] += 1
                continue
            group = reprints.group(key, item["body"])
            if group in hits:
                continue
            hits.add(group)
            if len(examples) < 2:
                analysis = decision["analysis"]
                examples.append(
                    {
                        "excerpt": item["body"][:300],
                        "link": item["link"],
                        "identity": analysis["identity"][:3],
                        "context": analysis["context"][:3],
                    }
                )
        if not seen:
            result.update(status="skipped", reason="limit")
            continue
        remaining -= len(seen)
        matches[slot] = hits
        matched = len(seen) - sum(rejected.values())
        result.update(
            status="evaluated",
            received=len(data),
            evaluated=len(seen),
            duplicates=duplicates,
            partial=len(seen) + duplicates < len(data),
            matched=matched,
            groups=len(hits),
            match_rate=matched / len(seen),
            rejected=dict(rejected),
            examples=examples,
        )

    # Prefer the source adding the most unseen relevant texts, not a second mirror.
    covered = set()
    ranking = []
    while matches:
        slot = max(matches, key=lambda s: (len(matches[s] - covered), len(matches[s]) / results[s]["evaluated"]))
        hits = matches.pop(slot)
        results[slot]["additional"] = len(hits - covered)
        results[slot]["useful_rate"] = len(hits - covered) / results[slot]["evaluated"]
        results[slot]["overlap"] = len(hits & covered)
        covered.update(hits)
        ranking.append(slot)
    return {
        "sources": results,
        "ranking": ranking,
        "unique_matches": len(covered),
        "evaluated": p.budget - remaining,
    }
