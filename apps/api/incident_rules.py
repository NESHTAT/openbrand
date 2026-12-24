"""Explicit per-strategy automation. A signal requests review, not a public response."""

import json
from typing import Literal

from fastapi import HTTPException
from pydantic import Field

from openbrand_core.search.strategy import Strict

from .core import audit, rows, sql
from .incidents import NewIncident, Uid, available, check_assignee, insert_incident

PATH = "/openbrand/projects/{pid}/incident-rules"
Trigger = Literal["escalate", "watch", "negative_shift", "volume_spike"]
TITLES = {
    "escalate": "Срочная проверка растущего негативного сюжета",
    "watch": "Проверить динамику негативного сюжета",
    "negative_shift": "Проверить рост доли негативных публикаций",
    "volume_spike": "Уточнить причину всплеска упоминаний",
}


class Rule(Strict):
    version: Uid
    revision: int = Field(ge=0, le=2147483646)
    triggers: set[Trigger] = Field(max_length=4)
    assignee: Uid | None = None
    response_minutes: int = Field(default=60, ge=1, le=10080)
    remind_minutes: int = Field(default=15, ge=0, le=1440)
    group_minutes: int = Field(default=180, ge=0, le=1440)


def load(db, p):
    stored = rows(
        db,
        """select revision,settings from ob_incident_rules
                         where project=:pid and version=:v""",
        pid=p["id"],
        v=p["version"],
    )
    if not stored:
        return Rule(version=p["version"], revision=0, triggers=set())
    return Rule(version=p["version"], revision=stored[0]["revision"], **stored[0]["settings"])


def reasons(rule, signal, warning):
    if signal.get("status") != "evaluated":
        return []
    matched = set(signal.get("kinds", []))
    if warning.get("status") == "evaluated":
        matched.update(item["level"] for item in warning["items"])
    return [kind for kind in TITLES if kind in matched and kind in rule.triggers]


def same_story(previous, current):
    """Only join unambiguous warnings with at least one shared publication."""

    def keys(warning):
        if not warning or warning.get("total") != 1 or len(warning["items"]) != 1:
            return set()
        return {e["fingerprint"] for e in warning["items"][0]["examples"]}

    return bool(keys(previous) & keys(current))


def apply_rule(db, p, run, result):
    """Runs with the project locked, inside the scheduled collection transaction."""
    signal, warning = result["signal"], result["early_warning"]
    if not signal["kinds"] and not warning["items"]:
        return
    rule = load(db, p)
    matched = reasons(rule, signal, warning)
    if not matched:
        return
    reason = matched[0]
    iid = None
    if rule.group_minutes:
        iid = sql(
            db,
            """select id from ob_incidents where project=:pid and version=:v
                   and rule_revision=:rev and automatic_reason=:reason and closed is null
                   and created>statement_timestamp()-make_interval(mins=>:minutes)
                   order by created desc limit 1""",
            pid=p["id"],
            v=p["version"],
            rev=rule.revision,
            reason=reason,
            minutes=rule.group_minutes,
        ).scalar()
        if iid is not None and reason in ("watch", "escalate"):
            previous = sql(
                db,
                """select r.result->'early_warning' from ob_incident_matches m join ob_runs r on r.id=m.run
                       where m.incident=:iid and r.project=:pid and r.version=:v order by m.run desc limit 1""",
                iid=iid,
                pid=p["id"],
                v=rule.version,
            ).scalar()
            if not same_story(previous, warning):
                iid = None
    if iid is None:
        uid = rule.assignee or p["owner"]
        if not available(db, p, uid):
            uid = p["owner"]
        x = NewIncident(
            version=rule.version,
            title=TITLES[reason],
            run=run,
            assignee=uid,
            response_minutes=rule.response_minutes,
            remind_minutes=rule.remind_minutes,
        )
        iid = insert_incident(db, p["id"], x, None, reason, rule.revision)["id"]
    sql(
        db,
        """insert into ob_incident_matches(run,incident,reasons)
               values(:run,:iid,cast(:reasons as jsonb))""",
        run=run,
        iid=iid,
        reasons=json.dumps(matched),
    )


def register(router, User, DB, owned, lock_writer, limit):
    @router.get(PATH)
    def settings(pid: int, u: User, db: DB):
        return load(db, owned(db, u, pid))

    @router.post(PATH + "/preview")
    def preview(pid: int, x: Rule, u: User, db: DB):
        limit(f"ob:rule-preview:{u['id']}", 15, 60)
        p = owned(db, u, pid)
        if p["version"] != x.version:
            raise HTTPException(409, "Версия стратегии изменилась")
        history = rows(
            db,
            """select id,created,result->'signal' as signal,result->'early_warning' as warning
                              from ob_runs where project=:pid and version=:v and not trial and result ? 'signal'
                              order by id desc limit 20""",
            pid=pid,
            v=x.version,
        )
        return {
            "examined": len(history),
            "matches": [
                {"run": r["id"], "created": r["created"], "reasons": hits}
                for r in history
                if (hits := reasons(x, r["signal"], r["warning"] or {}))
            ],
        }

    @router.post(PATH)
    def save(pid: int, x: Rule, u: User, db: DB):
        limit(f"ob:rules:{u['id']}", 15, 60)
        lock_writer(db, u)
        p = owned(db, u, pid, True)
        if p["version"] != x.version or load(db, p).revision != x.revision:
            raise HTTPException(409, "Настройки изменились. Обновите правило.")
        if x.triggers:
            check_assignee(db, p, x.assignee)
        sql(
            db,
            """insert into ob_incident_rules(project,version,revision,settings)
                   values(:pid,:v,:rev,cast(:settings as jsonb))
                   on conflict(project,version) do update set revision=excluded.revision,
                   settings=excluded.settings""",
            pid=pid,
            v=x.version,
            rev=x.revision + 1,
            settings=x.model_dump_json(exclude={"version", "revision"}),
        )
        audit(db, u["id"], "ob.rules.enable" if x.triggers else "ob.rules.disable", pid)
        return load(db, p)
