"""Screen comparable collection batches for accelerating negative stories."""

from collections import Counter
from datetime import timedelta

from openbrand_core.storage.database import rows

from .propagation import hostname
from .stories import WINDOW, groups


def review(posts, midpoint):
    previous = [p for p in posts if p["created"] < midpoint]
    recent = posts[len(previous) :]
    before = [p for p in previous if p["sentiment"] == "negative"]
    negative = [p for p in recent if p["sentiment"] == "negative"]
    if len(negative) < max(3, len(before) + 2, 2 * len(before)) or len(negative) * 2 < len(recent):
        return None
    if len({p["created"] for p in negative}) < 2:
        return None

    def hosts(items, key):
        return {host for p in items if (host := hostname(p[key]))}

    feeds = hosts(negative, "source")
    links = hosts(negative, "link")
    new_hosts = sorted(links - hosts(previous, "link"))
    escalate = len(negative) >= 5 and len(feeds) >= 2 and len(links) >= 2 and bool(new_hosts)
    actions = ["Сверьте тексты и даты публикаций: относятся ли они к одному событию?"]
    if len(feeds) < 2 or len(links) < 2:
        actions.append("Проверьте сообщения по независимому источнику перед эскалацией.")
    elif new_hosts:
        actions.append("Сравните сообщения на новых сайтах с ранними публикациями и проверьте цитирование.")
    if escalate:
        actions.append("Передайте примеры ответственному за коммуникации и запросите подтверждение фактов.")
    else:
        actions.append("Проверьте динамику после следующего планового сбора.")

    examples = {}
    for post in reversed(negative):
        host = hostname(post["link"]) or hostname(post["source"])
        examples.setdefault(
            host,
            {
                "fingerprint": post["fingerprint"],
                "link": post["link"],
                "excerpt": post["body"][:180],
                "collected": post["created"].isoformat(),
            },
        )
    return {
        "level": "escalate" if escalate else "watch",
        "previous": {"total": len(previous), "negative": len(before)},
        "recent": {"total": len(recent), "negative": len(negative)},
        "negative_feed_hosts": sorted(feeds),
        "negative_link_hosts": sorted(links)[:10],
        "new_negative_link_hosts": new_hosts[:10],
        "examples": list(examples.values())[:3],
        "actions": actions,
    }


def assess_stories(db, project, now, signal):
    baseline = signal.get("baseline_runs", [])
    if len(baseline) < 3:
        return {"status": signal["status"], "items": []}
    pid, version = project["id"], project["version"]
    history = rows(
        db,
        """select id,created,(result->'signal'->>'total')::int as total
                       from ob_runs where project=:pid and version=:v
                       and id=any(:runs) order by created""",
        pid=pid,
        v=version,
        runs=baseline[:3],
    )
    if len(history) != 3 or history[0]["created"] < now - timedelta(hours=24):
        return {"status": "outside_window", "items": []}
    times = [r["created"] for r in history] + [now]
    posts = rows(
        db,
        """select fingerprint,created,left(item->>'body',1200) as body,
               item->>'sentiment' as sentiment,item->>'source' as source,item->>'link' as link,
               coalesce(item->'regions','[]'::jsonb) as regions
           from ob_mentions where project=:pid and version=:v and created=any(:times)
             and item->>'source' like 'https://%'
           order by created,fingerprint limit :cap""",
        pid=pid,
        v=version,
        times=times,
        cap=WINDOW + 1,
    )
    if len(posts) > WINDOW:
        return {"status": "sample_limit", "items": []}
    received = Counter(post["created"] for post in posts)
    if received[now] != signal["total"] or any(received[r["created"]] != r["total"] for r in history):
        return {"status": "incomplete_archive", "items": []}
    warnings = []
    for cluster in groups(posts, project["config"]):
        warning = review(cluster["posts"], times[2])
        if warning:
            warnings.append(warning)
    warnings.sort(key=lambda w: (w["level"] == "escalate", w["recent"]["negative"]), reverse=True)
    return {
        "status": "evaluated",
        "prior_runs": [r["id"] for r in history],
        "examined": len(posts),
        "total": len(warnings),
        "items": warnings[:3],
    }


def recent_warnings(db, project):
    history = rows(
        db,
        """select id as run,created,result->'early_warning' as assessment
             from ob_runs where project=:pid and version=:v and not trial and result ? 'early_warning'
             order by id desc limit 20""",
        pid=project["id"],
        v=project["version"],
    )
    return {
        "version": project["version"],
        "latest": history[0] if history else None,
        "items": [row for row in history if row["assessment"]["items"]],
    }
