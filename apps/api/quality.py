"""Observed collection gaps and review leads, never an estimate of web recall."""

from collections import Counter
from datetime import timedelta
from itertools import pairwise

from openbrand_core.search.strategy import MonitoringProject

from .core import rows, sql
from .source_search import source_candidates


def source_report(slot, source, runs, queries):
    checks = [(r["id"], next((s for s in r["sources"] if s.get("slot") == slot), {})) for r in runs]
    verified = [s for _, s in checks if s.get("status") == "verified"]
    complete = [s for s in verified if s.get("complete") is True]
    measured = [s for s in verified if "processed" in s and "rejected" in s]
    rejected = Counter()
    for s in measured:
        rejected.update(s["rejected"])
    result = {
        "slot": slot,
        "url": source.url,
        "approved": source.approved,
        "latest": checks[0][1].get("status", "missing") if checks else "no_data",
        "verified": len(verified),
        "complete": len(complete),
        "accepted": sum(s.get("accepted", 0) for s in verified),
        "measured": len(measured),
        "processed": sum(s["processed"] for s in measured) if measured else None,
        "rejected": dict(rejected) if measured else None,
        "gaps": [
            {
                "run": rid,
                "status": s.get("status", "missing"),
                "reason": s.get("reason"),
                "complete": s.get("complete"),
                "retry_at": s.get("retry_at"),
            }
            for rid, s in checks
            if s.get("status") != "verified" or s.get("complete") is not True
        ],
    }
    if source.kind in ("search", "search_rss"):
        done = {s.get("query_index") for s in complete}
        result["unconfirmed_queries"] = [q for i, q in enumerate(queries) if i not in done]
    return result


def quality(db, project, days):
    config = MonitoringProject.model_validate(project["config"])
    now = sql(db, "select now()").scalar_one()
    params = {"pid": project["id"], "v": project["version"], "start": now - timedelta(days=days), "end": now}
    runs = rows(
        db,
        """select id,created,result->'sources' as sources from ob_runs
        where project=:pid and version=:v and not trial and created between :start and :end
          and exists(select 1 from jsonb_array_elements(result->'sources') s where s->>'kind'<>'file')
        order by created desc,id desc limit 51""",
        **params,
    )
    truncated = len(runs) > 50
    runs = runs[:50]
    sources = [
        source_report(i, s, runs, config.queries) for i, s in enumerate(config.sources) if s.kind != "file"
    ]
    threshold = timedelta(minutes=config.interval * 1.5)
    gaps = [
        {
            "after": older["id"],
            "before": newer["id"],
            "minutes": int((newer["created"] - older["created"]).total_seconds() // 60),
        }
        for newer, older in pairwise(runs)
        if newer["created"] - older["created"] > threshold
    ]
    context = bool(config.keywords or config.products or config.categories or config.regions)
    posts = rows(
        db,
        """select fingerprint,created,f.label,item->>'source' as source,item->>'link' as link,
             left(item->>'body',240) as excerpt,item->'identity' as identity,item->'context' as context
        from ob_mentions left join ob_relevance f using(project,fingerprint)
        where project=:pid and version=:v and created between :start and :end
          and item->>'source' like 'https://%'
        order by created desc,fingerprint desc limit 501""",
        **params,
    )
    review = [p for p in posts[:500] if context and p["identity"] and p["context"] == []]
    leads = source_candidates(project["config"].get("facts", []), config.sources)
    return {
        "version": project["version"],
        "start": params["start"],
        "end": now,
        "days": days,
        "active": project["active"],
        "runs": len(runs),
        "runs_truncated": truncated,
        "retention_limited": days > config.retention,
        "interval_minutes": config.interval,
        "latest_run": runs[0]["created"] if runs else None,
        "interval_gaps": gaps,
        "long_silence": now - runs[0]["created"] > threshold if runs and project["active"] else None,
        "sources": sources,
        "unconfigured_candidates": leads[:10],
        "review": {
            "context_configured": context,
            "examined": min(len(posts), 500),
            "truncated": len(posts) > 500,
            "without_context": len(review) if context else None,
            "pending": sum(p["label"] is None for p in review) if context else None,
            "examples": [p for p in review if p["label"] is None][:10],
        },
    }
