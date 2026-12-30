"""Recurring associations in collected texts; no inference of root causes."""

import re
from collections import Counter
from datetime import UTC, timedelta

from openbrand_core.search.strategy import norm

from .comparison import compare
from .core import rows
from .propagation import hostname
from .stories import STOP

MAX_POSTS = 2000
TOKEN = re.compile(r"[^\W_]+|[^\w\s]")
IGNORE = STOP | {"жалоба", "плохо", "авария", "сбой", "отказ", "failure", "outage"}


def labels(post, ignored):
    tags = {("category", norm(c)) for c in post["categories"] if c}
    previous = None
    for token in TOKEN.findall(norm(post["body"]))[:100]:
        if not 3 <= len(token) <= 48 or not token.isalpha() or token in ignored:
            previous = None
            continue
        if previous and token != previous:
            tags.add(("phrase", previous + " " + token))
        previous = token
    return tags


def distribution(total, negative, population, negatives):
    rest = population - total
    share = negative / total if total else None
    other = (negatives - negative) / rest if rest else None
    return {
        "total": total,
        "negative": negative,
        "negative_share": share,
        "other_negative_share": other,
        "gap_pp": round(100 * (share - other), 2) if rest >= 5 and total >= 3 else None,
    }


def excerpt(body, label):
    words = label.split()
    pattern = r"(?<!\w)" + r"\s+".join(re.escape(w) for w in words) + r"(?!\w)"
    match = re.search(pattern, body.replace("ё", "е").replace("Ё", "Е"), re.IGNORECASE)
    if not match:
        return body[:300]
    start = max(0, match.start() - 80)
    return body[start : start + 300]


def analyze(posts, start, config, current, previous):
    ignored = IGNORE.copy()
    for name in [config["subject"], *config["brands"], *config["aliases"]]:
        ignored.update(TOKEN.findall(norm(name)))
    # Keep only repeated negative labels before constructing the evidence lists.
    candidates = Counter()
    for post in posts:
        if post["created"] >= start and post["negative"]:
            candidates.update(labels(post, ignored))
    repeated = {key for key, n in candidates.items() if n >= 3}
    if not repeated:
        return []
    counts = Counter()
    matches = {key: [] for key in repeated}
    for post in posts:
        recent = post["created"] >= start
        for key in labels(post, ignored) & repeated:
            counts[key, recent, "total"] += 1
            if post["negative"]:
                counts[key, recent, "negative"] += 1
                if recent:
                    matches[key].append(post)
    findings = []
    for key, evidence in matches.items():
        kind, label = key
        stats = distribution(counts[key, True, "total"], len(evidence), current["total"], current["negative"])
        total = stats["total"]
        rest = current["total"] - total
        if (
            stats["gap_pp"] is None
            or 5 * (len(evidence) * current["total"] - current["negative"] * total) < total * rest
        ):
            continue
        prior = distribution(
            counts[key, False, "total"],
            counts[key, False, "negative"],
            previous["total"],
            previous["negative"],
        )
        dates = sorted({p["created"].astimezone(UTC).date() for p in evidence})
        examples = {}
        for post in evidence:
            host = hostname(post["link"]) or hostname(post["source"])
            if host and host not in examples:
                examples[host] = {
                    "host": host,
                    "fingerprint": post["fingerprint"],
                    "link": post["link"],
                    "body": post["body"],
                    "created": post["created"],
                }
        complete = current["coverage"] == "complete"
        recurrence = complete and len(dates) >= 3 and len(examples) >= 2
        change = None
        if complete and previous["coverage"] == "complete":
            change = stats["negative"] - prior["negative"]
        findings.append(
            {
                "kind": kind,
                "label": label,
                "current": stats,
                "previous": prior,
                "negative_change": change,
                "negative_dates": dates,
                "negative_hosts": len(examples),
                "recurring": recurrence,
                "examples": list(examples.values())[:3],
            }
        )
    findings.sort(
        key=lambda i: (
            not i["recurring"],
            -i["current"]["negative"],
            -i["current"]["gap_pp"],
            i["kind"],
            i["label"],
        )
    )
    for finding in findings[:10]:
        for sample in finding["examples"]:
            sample["excerpt"] = excerpt(sample.pop("body"), finding["label"])
    return findings


def issues(db, project, days, *, periods=None):
    if periods is None:
        periods = compare(db, [project], days)
    start, end = periods["start"], periods["end"]
    item = periods["items"][0]
    current, previous = item["current"], item["previous"]
    result = {
        "start": start,
        "end": end,
        "days": days,
        "version": project["version"],
        "current": current,
        "previous": previous,
        "items": [],
    }
    total = current["total"] + previous["total"]
    if total > MAX_POSTS:
        return {**result, "status": "sample_limit"}
    if current["negative"] < 3 or current["total"] < 8:
        return {**result, "status": "insufficient_data"}
    posts = rows(
        db,
        """select fingerprint,created,left(item->>'body',1200) as body,
                     item->>'sentiment'='negative' as negative, item->>'link' as link,
                     item->>'source' as source,coalesce(item->'categories','[]'::jsonb) as categories
              from ob_mentions where project=:pid and version=:v and created>=:first and created<:end
                and item->>'source' like 'https://%'
              order by created desc,fingerprint limit :cap""",
        pid=project["id"],
        v=project["version"],
        first=start - timedelta(days=days),
        end=end,
        cap=MAX_POSTS + 1,
    )
    for recent, summary in ((True, current), (False, previous)):
        subset = [p for p in posts if (p["created"] >= start) == recent]
        if len(subset) != summary["total"] or sum(bool(p["negative"]) for p in subset) != summary["negative"]:
            return {**result, "status": "archive_changed"}
    findings = analyze(posts, start, project["config"], current, previous)
    return {**result, "status": "evaluated", "items": findings[:10], "total": len(findings)}
