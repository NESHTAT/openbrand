"""Bounded lexical grouping of already collected mentions, ordered by collection time."""

import re
from collections import Counter
from datetime import UTC, timedelta

from openbrand_core.search.strategy import norm
from openbrand_core.storage.database import rows

from .propagation import exact_copies, hostname, propagation

WINDOW = 500
GAP = timedelta(hours=72)
STOP = {
    "для",
    "как",
    "или",
    "при",
    "что",
    "это",
    "его",
    "она",
    "они",
    "после",
    "уже",
    "также",
    "еще",
    "этом",
    "этой",
    "более",
    "было",
    "был",
    "будет",
    "сегодня",
    "вчера",
    "сообщили",
    "сообщает",
    "стало",
    "новый",
    "новая",
    "новости",
    "компания",
    "and",
    "for",
    "the",
    "with",
    "from",
    "that",
    "this",
    "has",
    "have",
    "was",
    "are",
    "will",
    "about",
    "after",
    "news",
    "today",
}


def words(text):
    return re.findall(r"\b[^\W_]{3,48}\b", norm(text))


def ignored_words(config):
    ignored = STOP.copy()
    for name in [config["subject"], *config["aliases"], *config["brands"]]:
        ignored.update(words(name))
    return ignored


def story_terms(body, ignored):
    distinct = dict.fromkeys(w for w in words(body) if w not in ignored and not w.isdigit())
    return set(list(distinct)[:48])


def similarity(anchor, terms):
    common = len(anchor & terms)
    return 2 * common / (len(anchor) + len(terms)) if common >= 3 else 0


def groups(posts, config):
    ignored = ignored_words(config)
    clusters = []
    for post in posts:
        terms = story_terms(post["body"], ignored)
        if len(terms) < 3:
            continue
        regions = set(post["regions"])
        best, score = None, 0
        for cluster in clusters:
            if post["created"] - cluster["posts"][-1]["created"] > GAP:
                continue
            if regions and cluster["regions"] and regions.isdisjoint(cluster["regions"]):
                continue
            # Compare to the original text to prevent chains of unrelated events.
            anchor = cluster["anchor"]
            match = similarity(anchor, terms)
            if match >= 0.55 and match > score:
                best, score = cluster, match
        if best is None:
            best = {"anchor": terms, "posts": [], "regions": regions, "terms": Counter()}
            clusters.append(best)
        if not best["regions"]:
            best["regions"] = regions
        best["posts"].append(post)
        best["terms"].update(terms)
    return [c for c in clusters if len(c["posts"]) > 1]


def priority(posts, now, partial):
    """Review priority, not a probability of reputational damage."""
    cutoff = now - timedelta(hours=24)
    total = negative = 0
    batches = set()
    evidence = {}
    for post in reversed(posts):
        if post["created"] <= cutoff:
            break
        source = post["source"]
        if not source or source == "file:import" or post["created"] > now:
            continue
        total += 1
        if post["sentiment"] != "negative":
            continue
        negative += 1
        batches.add(post["created"])
        host = hostname(source)
        if host:
            evidence.setdefault(host, post["fingerprint"])

    level = "normal" if total else "no_data"
    reasons = []
    if negative >= 3:
        level = "watch"
        reasons.append("repeated_negative")
        if len(evidence) >= 2:
            reasons.append("multiple_hosts")
        if len(batches) >= 2:
            reasons.append("multiple_collections")
        if negative * 2 >= total:
            reasons.append("negative_majority_or_half")
        if (
            not partial
            and negative >= 5
            and negative * 2 >= total
            and len(evidence) >= 2
            and len(batches) >= 2
        ):
            level = "high"
    return {
        "level": level,
        "reasons": reasons,
        "as_of": now,
        "partial": partial,
        "total_24h": total,
        "negative_24h": negative,
        "negative_share": negative / total if total else None,
        "negative_hosts": len(evidence),
        "negative_collections": len(batches),
        "examples": [{"host": host, "fingerprint": key} for host, key in list(evidence.items())[:3]],
    }


def summarize(cluster, detail, now, partial):
    posts = cluster["posts"]
    daily = {}
    sources = set()
    imports = negative = 0
    for post in posts:
        day = post["created"].astimezone(UTC).date().isoformat()
        point = daily.setdefault(day, {"day": day, "total": 0, "negative": 0})
        point["total"] += 1
        if post["sentiment"] == "negative":
            negative += 1
            point["negative"] += 1
        if post["source"] == "file:import":
            imports += 1
        elif post["source"]:
            sources.add(post["source"])
    terms = cluster["terms"]
    result = {
        "anchor": posts[0]["fingerprint"],
        "excerpt": posts[0]["body"][:180],
        "terms": sorted((t for t in terms if terms[t] >= 2), key=lambda t: (-terms[t], t))[:8],
        "first_seen": posts[0]["created"],
        "last_seen": posts[-1]["created"],
        "total": len(posts),
        "negative": negative,
        "source_count": len(sources),
        "imports": imports,
        "timeline": list(daily.values()),
        "priority": priority(posts, now, partial),
    }
    if detail:
        result["sources"] = sorted(sources)
        result["propagation"] = propagation(posts)
        result["mentions"] = [
            {
                "fingerprint": p["fingerprint"],
                "created": p["created"],
                "published": p["published"],
                "link_host": hostname(p["link"]),
                "feed_host": hostname(p["source"]),
                "excerpt": p["body"][:300],
                "sentiment": p["sentiment"],
                "link": p["link"],
                "source": p["source"],
            }
            for p in posts
        ]
    return result


def stories(db, project, anchor, order):
    data = rows(
        db,
        """select fingerprint,created,now() as as_of,left(item->>'body',1200) as body,
                     item->>'sentiment' as sentiment,item->>'source' as source,item->>'link' as link,
                     left(item->>'published',64) as published,
                     coalesce(item->'regions','[]'::jsonb) as regions
              from ob_mentions where project=:pid and version=:v
              order by created desc,fingerprint desc limit :cap""",
        pid=project["id"],
        v=project["version"],
        cap=WINDOW + 1,
    )
    posts = data[:WINDOW]
    clusters = groups(reversed(posts), project["config"])
    clusters.sort(key=lambda c: c["posts"][-1]["created"], reverse=True)
    items = []
    if posts:
        now = posts[0]["as_of"]
        partial = len(data) > WINDOW and data[WINDOW]["created"] > now - timedelta(hours=24)
        items = [
            summarize(c, bool(anchor), now, partial)
            for c in clusters
            if not anchor or c["posts"][0]["fingerprint"] == anchor
        ]
    if anchor and items:
        keys = [m["fingerprint"] for m in items[0]["mentions"]]
        items[0]["propagation"]["copies"] = exact_copies(db, project["id"], keys)
    if order == "priority":
        levels = {"high": 3, "watch": 2, "normal": 1, "no_data": 0}
        items.sort(
            key=lambda i: (levels[i["priority"]["level"]], i["priority"]["negative_24h"]), reverse=True
        )
    return {
        "version": project["version"],
        "examined": len(posts),
        "truncated": len(data) > WINDOW,
        "ungrouped": len(posts) - sum(len(c["posts"]) for c in clusters),
        "items": items,
    }
