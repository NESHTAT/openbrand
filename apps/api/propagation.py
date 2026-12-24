"""Two independent chronologies of observed texts. No inferred repost edges."""

from collections import Counter
from datetime import UTC, datetime
from itertools import groupby
from urllib.parse import urlsplit

from openbrand_core.storage.database import rows


def hostname(url):
    try:
        parsed = urlsplit(url or "")
        if parsed.scheme in ("http", "https") and parsed.hostname and "@" not in parsed.netloc:
            return parsed.hostname.rstrip(".").removeprefix("www.")
    except ValueError:
        pass
    return None


def publication_time(post):
    raw = post["published"]
    if not raw:
        return None, "missing"
    try:
        stamp = datetime.fromisoformat(raw)
        if stamp.tzinfo is None:
            return None, "no_timezone"
        stamp = stamp.astimezone(UTC)
    except (ValueError, OverflowError):
        return None, "invalid"
    if stamp > post["created"]:
        return None, "after_collection"
    return stamp, None


def chronology(entries):
    seen = set()
    steps = []
    entries.sort(key=lambda e: (e["time"], e["fingerprint"]))
    for stamp, simultaneous in groupby(entries, key=lambda e: e["time"]):
        batch = list(simultaneous)
        hosts = {e["host"] for e in batch}
        tones = Counter(e["sentiment"] or "unknown" for e in batch)
        steps.append(
            {
                "time": stamp,
                "elapsed_seconds": int((stamp - entries[0]["time"]).total_seconds()),
                "new_hosts": sorted(hosts - seen),
                "hosts_seen": len(seen | hosts),
                "sentiments": dict(tones),
                "fingerprints": [e["fingerprint"] for e in batch],
            }
        )
        seen.update(hosts)
    return steps


def propagation(posts):
    observed, published = [], []
    excluded = Counter()
    for post in posts:
        feed = hostname(post["source"])
        if not feed:
            continue
        link = hostname(post["link"])
        entry = {"host": link or feed, "fingerprint": post["fingerprint"], "sentiment": post["sentiment"]}
        observed.append({**entry, "time": post["created"].astimezone(UTC)})
        stamp, reason = publication_time(post)
        if reason:
            excluded[reason] += 1
        else:
            published.append({**entry, "time": stamp})
    return {
        "network_texts": len(observed),
        "dated_texts": len(published),
        "excluded_dates": dict(excluded),
        "observed": chronology(observed),
        "published": chronology(published),
    }


def exact_copies(db, pid, keys):
    observations = rows(
        db,
        """
        select c.fingerprint,c.created,c.link,c.published,s.config->'sources'->(c.slot::int)->>'url' as source
        from ob_copies c join ob_mentions m using(project,fingerprint)
        join ob_strategies s on s.project=m.project and s.version=m.version
        where c.project=:pid and c.fingerprint=any(:keys)
        order by c.created,c.fingerprint,c.slot limit 101
        """,
        pid=pid,
        keys=keys,
    )
    items = []
    for row in observations[:100]:
        stamp, reason = publication_time(row)
        items.append(
            {
                "fingerprint": row["fingerprint"],
                "created": row["created"],
                "source": row["source"],
                "link": row["link"],
                "link_host": hostname(row["link"]),
                "published": stamp,
                "date_issue": reason,
            }
        )
    return {"items": items, "truncated": len(observations) > 100}
