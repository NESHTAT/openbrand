"""Separate search retrieval from textual matches and human assessments."""

from datetime import timedelta

from .core import rows, sql

RUN_LIMIT = 120


def assess(item):
    reviewed = item["relevant"] + item["irrelevant"]
    item["reviewed"] = reviewed
    item["relevant_share"] = item["relevant"] / reviewed if reviewed else None
    item["unreviewed"] = item["attributed"] - reviewed
    if not item["attempts"]:
        return "not_tested"
    if not item["complete"]:
        return "incomplete"
    if item["attributed"] != item["accepted"]:
        return "missing_origin"
    if not item["accepted"]:
        if item["complete"] >= 3 and item["attempts"] == item["complete"]:
            return "review_query"
        return "collect_more"
    if reviewed < 5 or reviewed * 2 < item["accepted"]:
        return "review_examples"
    if item["complete"] < 2 or item["complete"] != item["attempts"]:
        return "collect_more"
    if item["relevant_share"] <= 0.2:
        return "refine"
    if item["relevant_share"] >= 0.8:
        return "keep"
    return "mixed"


def performance(db, project, days):
    config = project["config"]
    sources = [i for i, s in enumerate(config["sources"]) if s["kind"] in ("search", "search_rss")]
    queries = config["queries"] or (
        [config["subject"]] if any(config["sources"][i]["kind"] == "search_rss" for i in sources) else []
    )
    end = sql(db, "select now()").scalar_one()
    start = end - timedelta(days=days)
    params = {"pid": project["id"], "v": project["version"], "start": start, "end": end}
    runs = rows(
        db,
        """select id,created,result->'sources' as sources,result->'query_hits' as hits
        from ob_runs where project=:pid and version=:v and not trial and created between :start and :end
        and exists(select 1 from jsonb_array_elements(result->'sources') s where s->>'kind'<>'file')
        order by created desc,id desc limit :cap""",
        **params,
        cap=RUN_LIMIT + 1,
    )
    truncated = len(runs) > RUN_LIMIT
    runs = runs[:RUN_LIMIT]
    if truncated:
        params["start"] = runs[-1]["created"]
    items = [
        {
            "query": q,
            "index": i,
            "attempts": 0,
            "complete": 0,
            "errors": 0,
            "accepted": 0,
            "empty": 0,
            "measured_complete": 0,
            "duplicates": 0,
            "rejected": {},
            "attributed": 0,
            "relevant": 0,
            "irrelevant": 0,
            "examples": [],
            "text_matches": sum((r["hits"] or {}).get(q, 0) for r in runs) if config["queries"] else None,
        }
        for i, q in enumerate(queries)
    ]
    for run in runs:
        for check in run["sources"]:
            idx = check.get("query_index")
            if check.get("slot") not in sources or not isinstance(idx, int) or not 0 <= idx < len(items):
                continue
            item = items[idx]
            item["attempts"] += 1
            item["errors"] += check["status"] == "error"
            item["complete"] += check.get("complete") is True
            item["empty"] += check.get("complete") is True and check.get("received") == 0
            item["accepted"] += check.get("accepted", 0)
            if check.get("complete") and "processed" in check and "received" in check:
                item["measured_complete"] += 1
                item["duplicates"] += check["received"] - check["processed"]
                for reason, count in check.get("rejected", {}).items():
                    item["rejected"][reason] = item["rejected"].get(reason, 0) + count
    if sources and items:
        evidence = rows(
            db,
            """with ranked as (
            select (m.item->'search_origin'->>'query_index')::int as idx,
                   m.fingerprint,m.created,f.label,
                   count(*) over w as total,row_number() over (w order by m.created desc,m.fingerprint) as rn
            from ob_mentions m left join ob_relevance f using(project,fingerprint)
            where m.project=:pid and m.version=:v and m.created between :start and :end
              and m.item->>'source' like 'https://%' and m.item ? 'search_origin'
            window w as (partition by m.item->'search_origin'->>'query_index',f.label)
        )
        select r.*,m.item->>'link' as link,left(m.item->>'body',180) as excerpt,
               m.item->'search_origin'->'slot' as slot
        from ranked r join ob_mentions m on m.project=:pid and m.fingerprint=r.fingerprint and m.version=:v
        where rn<=2 order by r.created desc,r.fingerprint""",
            **params,
        )
        for post in evidence:
            item = items[post["idx"]]
            if post["rn"] == 1:
                item["attributed"] += post["total"]
                if post["label"]:
                    item[post["label"]] += post["total"]
            item["examples"].append(
                {k: post[k] for k in ("fingerprint", "label", "created", "slot", "link", "excerpt")}
            )
    for item in items:
        if not item["measured_complete"]:
            item["duplicates"] = item["rejected"] = None
        item["action"] = assess(item)
    return {
        "version": project["version"],
        "days": days,
        "start": params["start"],
        "end": end,
        "runs": len(runs),
        "truncated": truncated,
        "retention_limited": days > config["retention"],
        "search_slots": sources,
        "items": items,
    }
