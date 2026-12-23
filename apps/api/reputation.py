"""Net sentiment of monitored texts, with additive source contributions."""

from .comparison import compare
from .core import rows

MINIMUM = 10


def score(period):
    eligible = period["positive"] + period["negative"] + period["neutral"]
    reasons = []
    if period["coverage"] != "complete":
        reasons.append(period["coverage"])
    if eligible < MINIMUM:
        reasons.append("small_sample")
    value = None if reasons else 100 * (period["positive"] - period["negative"]) / eligible
    return {
        **period,
        "classified": eligible,
        "index": round(value, 2) if value is not None else None,
        "reasons": reasons,
    }


def drivers(db, project, start, end, current, previous):
    data = rows(
        db,
        """
        with counts as (
          select item->>'source' as source, created>=:start as recent,
                 count(*) as total,
                 count(*) filter(where item->>'sentiment'='positive') as positive,
                 count(*) filter(where item->>'sentiment'='negative') as negative,
                 count(*) filter(where item->>'sentiment'='neutral') as neutral,
                 min(fingerprint) filter(where item->>'sentiment'='positive') as pos,
                 min(fingerprint) filter(where item->>'sentiment'='negative') as neg
          from ob_mentions where project=:pid and version=:v and created>=:first and created<:end
            and item->>'source' like 'https://%'
          group by 1,2
        )
        select c.*,m.fingerprint,m.created,left(m.item->>'body',180) as excerpt,
               m.item->>'link' as link,m.item->>'sentiment' as sentiment
        from counts c left join ob_mentions m on m.project=:pid and m.fingerprint in (c.pos,c.neg)
        order by c.source,c.recent desc,m.fingerprint
        """,
        pid=project["id"],
        v=project["version"],
        first=start - (end - start),
        start=start,
        end=end,
    )
    buckets = {}
    fields = ("total", "positive", "negative", "neutral")
    for row in data:
        label = "current" if row["recent"] else "previous"
        bucket = buckets.setdefault(
            row["source"],
            {
                "source": row["source"],
                "current": dict.fromkeys(fields, 0),
                "previous": dict.fromkeys(fields, 0),
                "examples": [],
            },
        )
        bucket[label] = {k: row[k] for k in fields}
        if row["fingerprint"]:
            bucket["examples"].append(
                {
                    "period": label,
                    **{k: row[k] for k in ("fingerprint", "created", "excerpt", "link", "sentiment")},
                }
            )

    # A retention sweep between the two reads must not mix incompatible snapshots.
    for label, totals in (("current", current), ("previous", previous)):
        if any(sum(b[label][k] for b in buckets.values()) != totals[k] for k in fields):
            return None
    for bucket in buckets.values():
        now, before = bucket["current"], bucket["previous"]
        delta = (now["positive"] - now["negative"]) / current["classified"] - (
            before["positive"] - before["negative"]
        ) / previous["classified"]
        bucket["change_points"] = round(100 * delta, 4)
    return sorted(buckets.values(), key=lambda b: (-abs(b["change_points"]), b["source"]))


def reputation(db, project, days):
    comparison = compare(db, [project], days)
    item = comparison["items"][0]
    current, previous = score(item["current"]), score(item["previous"])
    delta, sources = None, None
    if current["index"] is not None and previous["index"] is not None:
        sources = drivers(db, project, comparison["start"], comparison["end"], current, previous)
        delta = round(current["index"] - previous["index"], 2)
    return {
        "version": project["version"],
        "method": "net_sentiment_v1",
        "minimum": MINIMUM,
        "start": comparison["start"],
        "end": comparison["end"],
        "days": days,
        "current": current,
        "previous": previous,
        "change_points": delta,
        "sources": sources,
        "timeline": item["timeline"],
    }
