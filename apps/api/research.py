"""Resolve the subject conservatively before enriching a monitoring draft."""

import re
from http.client import HTTPException

from pydantic import ValidationError

from openbrand_core.collectors.network import UpstreamError
from openbrand_core.collectors.openbrand import discover, industry_peers
from openbrand_core.search.strategy import MonitoringProject, norm, propose, unique

from .source_search import reason, review_step, search_sources, source_candidates

FIELDS = {
    "aliases": ("Название", "Алиас", "Официальное название"),
    "brands": ("Бренды",),
    "products": ("Продукты и услуги",),
    "keywords": ("Отрасль", "Направления"),
    "regions": ("Страна", "Территория"),
}


def ranked(p, candidates):
    terms = unique([*p.regions, *p.keywords, *p.products, *p.categories])
    results = []
    for candidate in candidates[:8]:
        description = norm(candidate.get("description") or "")
        matches = [
            term for term in terms if re.search(r"(?<!\w)" + re.escape(norm(term)) + r"(?!\w)", description)
        ]
        results.append(
            dict(candidate, exact=norm(candidate.get("name") or "") == norm(p.subject), context=matches)
        )
    return sorted(results, key=lambda item: (item["exact"], len(item["context"])), reverse=True)


LOOKUP_ERRORS = (
    ValueError, KeyError, TypeError, AttributeError, OSError, HTTPException, UpstreamError,
    RecursionError, OverflowError,
)


def research_draft(p, prepare):
    if p.mode == "Manual":
        return {"config": p}
    automatic = p.mode == "Automatic"
    checks = []
    facts = []
    industry = None
    status = "selected" if p.entity else "not_found"
    try:
        if not p.entity:
            choices = ranked(p, discover(p)["candidates"])
            if choices:
                if not automatic or len(choices) != 1 or not choices[0]["exact"]:
                    return {"resolution": "choose", "candidates": choices}
                p = MonitoringProject.model_validate({**p.model_dump(), "entity": choices[0]["id"]})
                status = "single_exact"
        if p.entity:
            profile = discover(p)
            facts = profile["facts"]
            industry = profile.get("industry")
            if status == "single_exact" and not any(
                f["field"] == "Название" and norm(f["value"]) == norm(p.subject) for f in facts
            ):
                return {"resolution": "choose", "candidates": choices}
    except LOOKUP_ERRORS as exc:
        if not automatic:
            raise
        if not p.entity or status == "single_exact":
            p = p.model_copy(update={"entity": ""})
        facts = []
        status = "unavailable"
        checks.append({"kind": "wikidata", "status": "error", "reason": reason(exc)})

    update = p.model_dump()
    for field, labels in FIELDS.items():
        update[field] = unique([*update[field], *(f["value"] for f in facts if f["field"] in labels)])
    if facts:
        origin = f"https://www.wikidata.org/wiki/{p.entity}"
        confirmed = [
            f
            for f in update["facts"]
            if f["status"] == "user_confirmed" and f["url"].partition("#")[0] == origin
        ]
        existing = {(f["field"], f["value"]) for f in confirmed}
        update["facts"] = (confirmed + [f for f in facts if (f["field"], f["value"]) not in existing])[:200]
    try:
        enriched = MonitoringProject.model_validate(update)
    except ValidationError:
        if not automatic:
            raise
        enriched, facts, status = p, [], "unavailable"
        checks.append({"kind": "wikidata", "status": "error", "reason": "invalid_response"})
    result = search_sources(p, facts=facts)
    draft = enriched.model_copy(update={"sources": result["sources"]})
    config = propose(draft) if status == "unavailable" else prepare(draft)
    peers = []
    if industry and industry["types"] and facts and status != "unavailable":
        seen = {norm(v) for v in [p.subject, *config.aliases, *config.competitors, *config.brands]}
        seen.update(norm(f["value"]) for f in facts if f["field"] in ("Головная организация", "Дочерние организации"))
        try:
            for peer in industry_peers(p, industry):
                key = norm(peer["name"])
                if key and key not in seen:
                    peers.append(peer)
                    seen.add(key)
            checks.append({"kind": "peers", "status": "ok", "count": len(peers)})
        except LOOKUP_ERRORS as exc:
            checks.append({"kind": "peers", "status": "error", "reason": reason(exc)})
    return {
        "config": config,
        "source_candidates": source_candidates(facts, config.sources),
        "peers": peers,
        "resolution": status,
        "evidence": result["evidence"],
        "checks": checks + result["checks"],
    }


def refresh_candidates(p, read_page):
    """Look for additions without changing a saved strategy or consuming its slots."""
    facts, checks = [], []
    if p.entity:
        try:
            facts = discover(p)["facts"]
            checks.append({"kind": "wikidata", "status": "ok"})
        except LOOKUP_ERRORS as exc:
            checks.append({"kind": "wikidata", "status": "error", "reason": reason(exc)})
    result = search_sources(p, facts=facts, read_page=read_page, preview=True)
    leads = {item["url"]: item for item in source_candidates(facts, p.sources)}
    configured = {s.url for s in p.sources}
    for source in result["sources"]:
        if source.url in configured:
            continue
        refs = result["evidence"][source.url]
        if source.url not in leads:
            step = review_step(source)
            leads[source.url] = {
                "label": source.topic or source.kind, "url": source.url,
                "source": source.model_dump() if step in ("review", "host_policy") else None,
                "origin": refs[0]["origin"], "fetched": refs[0]["found_at"], "next_step": step,
            }
        leads[source.url]["evidence"] = refs
    return {"source_candidates": list(leads.values()), "checks": checks + result["checks"]}
