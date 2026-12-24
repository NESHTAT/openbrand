"""Screen consecutive scheduled samples for persistent negative sentiment."""

from collections import Counter
from datetime import timedelta
from itertools import pairwise

from openbrand_core.storage.database import rows, sql

from .propagation import hostname

WINDOW = 3


def metrics(runs):
    total = sum(r["total"] for r in runs)
    negative = sum(r["negative"] for r in runs)
    return {
        "runs": [r["id"] for r in runs],
        "total": total,
        "negative": negative,
        "negative_share": negative / total if total else None,
    }


def query_mix(runs):
    mix = Counter()
    for run in runs:
        for check in run["sources"]:
            if check["kind"] in ("search", "search_rss"):
                if "query_index" not in check or "slot" not in check:
                    return None
                mix[check["slot"], check["query_index"]] += 1
    return mix


def persistent_shift(db, project, history):
    if len(history) < WINDOW * 2:
        return {"status": "warming_up"}
    if any(r["status"] not in ("warming_up", "evaluated") for r in history):
        return {"status": "interrupted"}
    interval = timedelta(minutes=project["config"]["interval"])
    if any(not interval * 0.75 <= b["created"] - a["created"] <= interval * 1.5
           for a, b in pairwise(history)):
        return {"status": "irregular_interval"}
    prior, current = history[:WINDOW], history[WINDOW:]
    mix = query_mix(prior)
    if mix is None or mix != query_mix(current):
        return {"status": "query_mix_changed"}
    before, recent = metrics(prior), metrics(current)
    summary = {"previous": before, "recent": recent}
    if min(before["total"], recent["total"]) < 15 or min(r["total"] for r in history) < 3:
        return dict(summary, status="small_sample")
    # Integer comparisons keep exact threshold values inclusive.
    n, t = before["negative"], before["total"]
    m, u = recent["negative"], recent["total"]
    summary["increase_pp"] = round(100 * (m / u - n / t), 2)
    detected = (
        m >= n + 3 and 10 * m >= 3 * u and 5 * (m * t - n * u) >= t * u
        and all(r["negative"] >= 2 and 10 * (r["negative"] * t - n * r["total"]) >= t * r["total"]
                for r in current)
    )
    if not detected:
        return dict(summary, status="evaluated", detected=False)

    # A scheduled batch has at most 500 unique texts. Verify both periods
    # against the retained archive before presenting a warning with evidence.
    posts = rows(
        db,
        """select created, fingerprint, item->>'sentiment' as tone,
                  item->>'source' as source,item->>'link' as link,left(item->>'body',180) as excerpt
             from ob_mentions where project=:pid and version=:v and created=any(:times)
               and item->>'source' like 'https://%'
             order by created,fingerprint limit 3001""",
        pid=project["id"], v=project["version"], times=[r["created"] for r in history],
    )
    counts = Counter(p["created"] for p in posts)
    negatives = Counter(p["created"] for p in posts if p["tone"] == "negative")
    if any(counts[r["created"]] != r["total"] or negatives[r["created"]] != r["negative"] for r in history):
        return dict(summary, status="incomplete_archive")
    feeds, links, examples = set(), set(), []
    for run in current:
        batch = [p for p in posts if p["created"] == run["created"] and p["tone"] == "negative"]
        example = next((p for p in batch if hostname(p["link"]) not in links), batch[0])
        examples.append({"run": run["id"], "fingerprint": example["fingerprint"],
                         "excerpt": example["excerpt"], "link": example["link"]})
        feeds.update(h for p in batch if (h := hostname(p["source"])))
        links.update(h for p in batch if (h := hostname(p["link"])))
    return dict(summary, status="evaluated", detected=True, examples=examples,
                feed_hosts=sorted(feeds), link_hosts=sorted(links)[:10], link_host_count=len(links))


def risks(db, project):
    history = rows(
        db,
        """select id,created,result->'sources' as sources,
                  result->'signal'->>'status' as status,result->'signal'->'kinds' as kinds,
                  result->'signal'->'examples' as examples,
                  (result->>'relevant')::int as total,(result->>'negative')::int as negative,
                  result->'early_warning' as warning
             from ob_runs where project=:pid and version=:v and not trial and result ? 'signal'
             order by id desc limit 6""",
        pid=project["id"], v=project["version"],
    )[::-1]
    latest = history[-1] if history else None
    result = {
        "version": project["version"], "priority": None, "reasons": [], "actions": [],
        "timeline": [{key: r[key] for key in ("id", "created", "total", "negative", "status")} for r in history],
    }
    if not project["active"]:
        return dict(result, status="paused")
    if not latest:
        return dict(result, status="no_runs")
    age = sql(db, "select now()").scalar_one() - latest["created"]
    if project["failures"] or age > timedelta(minutes=1.5 * project["config"]["interval"]):
        return dict(result, status="collection_gap")
    if latest["status"] != "evaluated":
        return dict(result, status=latest["status"])
    trend = (persistent_shift(db, project, history)
             if all(r["total"] is not None and r["negative"] is not None for r in history)
             else {"status":"incomplete_archive"})
    warning = latest["warning"] or {}
    reasons = list(latest["kinds"] or [])
    if warning.get("items"):
        reasons.append("accelerating_story")
    if trend.get("detected"):
        reasons.append("persistent_negative_shift")
    result.update(trend=trend, reasons=reasons, story_status=warning.get("status"), run=latest["id"])
    result["stories"] = warning.get("items", [])
    result["signal_examples"] = latest["examples"] or []
    complete = trend["status"] == warning.get("status") == "evaluated"
    if reasons:
        urgent = any(w["level"] == "escalate" for w in warning.get("items", []))
        priority = "escalate" if urgent else "watch"
        actions = ["Сверьте тексты, даты публикации и первоисточники."]
        if reasons == ["volume_spike"]:
            actions.append("Проверьте повод роста интереса: сам объём не указывает на негатив.")
        if trend.get("detected"):
            actions.append("Сопоставьте жалобы из трёх сборов и проверьте, повторяется ли одна проблема.")
        if urgent:
            actions.append("Передайте примеры ответственному за коммуникации для проверки.")
        result.update(priority=priority, actions=actions)
    return dict(result, status="evaluated" if complete else "partial")
