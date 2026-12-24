"""Rehearse conservative strategy edits against the retained network archive."""

import hashlib
import json
import re
from typing import Literal

from fastapi import HTTPException
from pydantic import Field

from openbrand_core.search.strategy import MonitoringProject, Strict, norm

from .core import audit, rows, sql
from .outcomes import outcome
from .query_performance import performance
from .relevance import learning
from .stories import WINDOW

PATH = "/openbrand/projects/{pid}/optimization"
Scope = Literal["all", "queries", "exclusions"]


class Approval(Strict):
    version: int = Field(ge=1, le=2147483647)
    scope: Scope = "all"
    plan_id: str = Field(pattern=r"^[a-f0-9]{64}$")


def plan(db, project, scope):
    config = project["config"]
    posts = rows(
        db,
        """select m.fingerprint,m.item->>'body' as body,m.item->>'link' as link,m.item->>'source' as source,
        m.item->'search_origin'->'query_index' as origin,m.item->'queries' as matches,f.label,f.revision
        from ob_mentions m left join ob_relevance f using(project,fingerprint)
        where m.project=:pid and m.version=:v and m.item->>'source' like 'https://%'
        order by m.created desc,m.fingerprint limit :cap""",
        pid=project["id"],
        v=project["version"],
        cap=WINDOW + 1,
    )
    report = {
        "version": project["version"],
        "scope": scope,
        "active": project["active"],
        "examined": min(WINDOW, len(posts)),
        "add_exclusions": [],
        "remove_queries": [],
        "skipped": [],
        "plan_id": None,
    }
    if len(posts) > WINDOW:
        return dict(report, status="archive_limit")
    if not posts:
        return dict(report, status="no_data")
    noise = {i for i, p in enumerate(posts) if p["label"] == "irrelevant"}
    removed = set()
    queries = list(config["queries"])
    if scope != "exclusions" and len(queries) > 1:
        metrics = performance(db, project, 30)
        search_urls = {config["sources"][slot]["url"] for slot in metrics["search_slots"]}
        incomplete = any(
            not p["matches"] or (p["source"] in search_urls and p["origin"] is None) for p in posts
        )
        for item in metrics["items"]:
            if item["action"] != "refine":
                continue
            query = item["query"]
            remaining = [q for q in queries if q != query]
            if incomplete or not remaining or queries.count(query) != 1:
                report["skipped"].append({"query": query, "reason": "insufficient_coverage"})
                continue
            origins = {i for i, p in enumerate(posts) if p["origin"] == item["index"]}
            # A different phrase may match locally but never retrieve the same article.
            retained = set(remaining)
            lost = {i for i, p in enumerate(posts) if retained.isdisjoint(p["matches"])}
            if not (lost | origins) <= noise:
                report["skipped"].append({"query": query, "reason": "protected_publications"})
                continue
            report["remove_queries"].append(
                {
                    "query": query,
                    "index": item["index"],
                    "retrieved": len(origins),
                    "reviewed": item["reviewed"],
                    "examples": [posts[i]["fingerprint"] for i in sorted(origins)[:3]],
                }
            )
            queries = remaining
            removed = lost
    exclusions = list(config["exclude"])
    if scope != "queries" and len(exclusions) < 60:
        suggestions = learning(db, project)["suggestions"]
        texts = [norm(p["body"]) for p in posts] if suggestions else []
        for candidate in suggestions:
            term = candidate["term"]
            pattern = re.compile(r"(?<!\w)" + re.escape(term) + r"(?!\w)")
            affected = {i for i, text in enumerate(texts) if pattern.search(text)}
            if not affected <= noise:
                report["skipped"].append({"term": term, "reason": "protected_publications"})
                continue
            if len(affected - removed) < 2:
                continue
            report["add_exclusions"].append(term)
            exclusions.append(term)
            removed.update(affected)
            if len(exclusions) == 60 or len(report["add_exclusions"]) == 3:
                break
    report["impact"] = {
        "retained": len(posts) - len(removed),
        "filtered_irrelevant": len(removed),
        "remaining_irrelevant": len(noise - removed),
        "examples": [
            {
                "fingerprint": posts[i]["fingerprint"],
                "link": posts[i]["link"],
                "excerpt": posts[i]["body"][:180],
            }
            for i in sorted(removed)[:5]
        ],
    }
    if not report["remove_queries"] and not report["add_exclusions"]:
        return dict(report, status="no_changes")
    report.update(status="ready", queries=queries, exclude=exclusions)
    snapshot = [project["id"], report, [(p["fingerprint"], p["revision"]) for p in posts]]
    report["plan_id"] = hashlib.sha256(json.dumps(snapshot, sort_keys=True).encode()).hexdigest()
    return report


def register(router, User, DB, owned, lock_writer, limit, replace):
    @router.get(PATH + "/outcome")
    def results(pid: int, u: User, db: DB, days: int = 7):
        if days not in (1, 7, 30):
            raise HTTPException(422, "Выберите 1, 7 или 30 суток")
        limit(f"ob:outcome:{u['id']}", 15, 60)
        return outcome(db, owned(db, u, pid), days)

    @router.get(PATH)
    def preview(pid: int, u: User, db: DB, scope: Scope = "all"):
        limit(f"ob:optimization:{u['id']}", 10, 60)
        return plan(db, owned(db, u, pid), scope)

    @router.post(PATH + "/apply")
    def apply(pid: int, x: Approval, u: User, db: DB):
        limit(f"ob:optimize:{u['id']}", 5, 60)
        lock_writer(db, u)
        p = owned(db, u, pid, True)
        if p["version"] != x.version:
            raise HTTPException(409, "Версия стратегии изменилась")
        report = plan(db, p, x.scope)
        if report["plan_id"] != x.plan_id:
            raise HTTPException(409, "План изменился. Повторите проверку.")
        config = MonitoringProject.model_validate(
            {**p["config"], "queries": report["queries"], "exclude": report["exclude"]}
        )
        replace(db, pid, x.version + 1, config)
        sql(db, "insert into ob_optimizations(project,version) values(:pid,:v)", pid=pid, v=x.version + 1)
        audit(db, u["id"], "ob.optimize", pid)
        return {"id": pid, "version": x.version + 1, "active": False, "rollback_revision": x.version}
