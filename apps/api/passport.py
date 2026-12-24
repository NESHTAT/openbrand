"""Read-only project passport and explicit, server-sourced legal-name checks."""

import json
import re
from urllib.parse import urlsplit

from openbrand_core.collectors.network import fetch_public
from openbrand_core.collectors.openbrand import wiki
from openbrand_core.search.strategy import MonitoringProject
from openbrand_core.storage.database import rows

from .reputation import reputation


def valid_lei(code):
    if not re.fullmatch(r"[A-Z0-9]{18}[0-9]{2}", code):
        return False
    digits = "".join(str(int(char, 36)) for char in code)
    return int(digits) % 97 == 1


def legal_name_check(entity):
    if not re.fullmatch(r"Q[1-9][0-9]{0,12}", entity):
        return {"status": "no_entity"}
    item = wiki(action="wbgetentities", ids=entity, props="claims")["entities"][entity]
    if item.get("id") != entity or "missing" in item:
        raise ValueError("Invalid entity")

    def values(prop):
        claims = item["claims"].get(prop, [])
        if len(claims) > 64:
            raise ValueError("Too many claims")
        for claim in claims:
            if claim.get("rank") == "deprecated" or "P582" in claim.get("qualifiers", {}):
                continue
            yield claim["mainsnak"].get("datavalue", {}).get("value")

    result = {"wikidata": f"https://www.wikidata.org/wiki/{entity}", "entity": entity}
    codes = {code for code in values("P1278") if isinstance(code, str)}
    if len(codes) != 1:
        return dict(result, status="ambiguous_lei" if codes else "no_lei")
    code = codes.pop()
    if not valid_lei(code):
        return dict(result, status="invalid_lei")
    names = sorted({
        name["text"].strip() for name in values("P1448")
        if isinstance(name, dict) and isinstance(name.get("text"), str)
        and name["text"].isprintable() and 0 < len(name["text"].strip()) <= 500
    })
    url = f"https://api.gleif.org/api/v1/lei-records/{code}"
    record = json.loads(fetch_public(urlsplit(url), 128000, "application/vnd.api+json"))["data"]
    if record["type"] != "lei-records" or record["id"] != code:
        raise ValueError("Wrong registry record")
    attrs = record["attributes"]
    legal = attrs["entity"]["legalName"]["name"].strip()
    state = attrs["registration"]["status"]
    if not legal or len(legal) > 500 or not legal.isprintable() or not re.fullmatch("[A-Z_]{1,48}", state):
        raise ValueError("Invalid registry fields")
    # Do not strip legal suffixes, punctuation or transliterate names.
    matches = any(name.lower().split() == legal.lower().split() for name in names)
    status = "match" if matches else "different" if names else "no_official_name"
    return dict(result, status=status, lei=code, gleif=url, registration=state,
                official_names=names, registry_name=legal)


def passport(db, project, days):
    pid, version = project["id"], project["version"]
    cfg = MonitoringProject.model_validate(project["config"])
    snapshot = rows(
        db,
        """select (select jsonb_build_object('checked',checked,'evidence',evidence)
                   from ob_identity_checks where project=:pid and version=:v) as identity_check,
                  (select jsonb_build_object('id',id,'created',created,'sources',result->'sources',
                                             'signal',result->'signal'->>'status')
                   from ob_runs where project=:pid and version=:v and not trial and result ? 'signal'
                   order by id desc limit 1) as last_run""",
        pid=pid, v=version,
    )[0]
    last = snapshot["last_run"]
    checks = {c["slot"]: c for c in last["sources"] if "slot" in c} if last else {}
    sources = []
    for slot, source in enumerate(cfg.sources):
        check = checks.get(slot)
        sources.append({
            "slot": slot, "kind": source.kind, "url": source.url, "channel": source.channel,
            "geography": source.geography, "approved": source.approved,
            "auth_required": source.auth_required, "last_check": check,
        })
    return {
        "project": pid, "version": version,
        "profile": cfg.model_dump(include={"subject", "entity", "aliases", "brands", "products", "facts"}),
        "strategy": cfg.model_dump(include={"mode", "goals", "regions", "languages", "competitors",
                                            "keywords", "categories", "queries", "exclude", "interval"}),
        "identity_check": snapshot["identity_check"],
        "monitoring": {
            "active": project["active"], "due": project["due"] if project["active"] else None,
            "failures": project["failures"], "sources": sources,
            "last_run": {k: last[k] for k in ("id", "created", "signal")} if last else None,
        },
        "reputation": reputation(db, project, days),
    }
