"""Rank actionable observations without treating missing coverage as low risk."""

from datetime import UTC

from .core import rows
from .incidents import workload
from .quality import quality
from .query_performance import performance
from .risks import risks

PRIORITIES = ("urgent", "attention", "review")


def project_audit(db, project, days):
    collection = quality(db, project, days)
    risk = risks(db, project)
    queue = workload(db, project["id"])
    findings = []

    def add(priority, code, action, path, **evidence):
        findings.append(
            {
                "priority": priority,
                "code": code,
                "action": action,
                "evidence": evidence,
                "detail": f"/api/v1/openbrand/projects/{project['id']}/{path}",
            }
        )

    if queue["overdue"]:
        add(
            "urgent",
            "overdue",
            f"Проверьте просроченные инциденты: {queue['overdue']}.",
            "incidents?overdue=true",
            count=queue["overdue"],
        )
    linked = None
    if risk["reasons"]:
        cards = rows(
            db,
            """select i.id,i.status from ob_incidents i
            where i.project=:pid and i.version=:v and (i.run=:run or i.id=(
              select incident from ob_incident_matches where run=:run))
            order by (i.closed is null) desc,i.id desc limit 1""",
            pid=project["id"],
            v=project["version"],
            run=risk["run"],
        )
        linked = cards[0] if cards else None
    if linked and linked["status"] == "open" and risk["priority"] == "escalate":
        add(
            "urgent",
            "open_risk",
            "Проверьте срочный сигнал в уже открытой карточке.",
            f"incidents/{linked['id']}",
            run=risk["run"],
            incident=linked["id"],
        )
    elif risk["reasons"] and not linked:
        urgent = risk["priority"] == "escalate"
        add(
            "urgent" if urgent else "attention",
            "risk",
            "Передайте растущий негативный сюжет ответственному для проверки."
            if urgent
            else risk["actions"][0],
            "risks",
            run=risk["run"],
            reasons=risk["reasons"],
        )
    if queue["needs_assignment"]:
        add(
            "attention",
            "assignment",
            f"Назначьте ответственных. Карточек без исполнителя: {queue['needs_assignment']}.",
            "incidents?unassigned=true",
            count=queue["needs_assignment"],
        )
    sources = collection["sources"]
    detail = f"quality?days={days}"
    if not sources:
        add("review", "no_sources", "Если нужен автоматический сбор, добавьте сетевой источник.", detail)
    elif not any(s["kind"] != "file" and s["approved"] and not s["auth_required"]
                 for s in project["config"]["sources"]):
        add("attention", "no_permission", "Нет разрешённых сетевых источников без авторизации. Проверьте условия подключения.", detail)
    elif not project["active"]:
        add(
            "review",
            "paused",
            "Сбор остановлен. Если пауза не запланирована, проверьте настройки запуска.",
            detail,
        )
    elif not collection["runs"]:
        add(
            "attention" if project["failures"] else "review",
            "no_runs",
            "В выбранном периоде нет плановых сборов. Сверьте расписание.",
            detail,
        )
    elif risk["status"] == "collection_gap":
        add(
            "attention",
            "collection_gap",
            "Проверьте задержку планового сбора и журнал ошибок.",
            detail,
            failures=project["failures"],
            latest_run=collection["latest_run"],
        )
    gaps = [s for s in sources if s["gaps"] and s["latest"] in ("error", "backoff", "unchecked", "missing")]
    if gaps:
        add(
            "attention" if project["active"] else "review",
            "source_errors",
            f"Проверьте доступность источников: {len(gaps)}. Учитывайте время повторной попытки.",
            detail,
            checks=[{"slot": s["slot"], **s["gaps"][0]} for s in gaps],
        )
    incomplete = [s for s in sources if any(g["status"] == "verified" for g in s["gaps"])]
    if incomplete:
        add(
            "review",
            "partial_processing",
            "Сверьте лимит обработки и время сбора: не все выдачи проверены.",
            detail,
            slots=[s["slot"] for s in incomplete],
        )
    if collection["interval_gaps"]:
        add(
            "review",
            "interval_gaps",
            "Сопоставьте перерывы между сборами с запланированными паузами.",
            detail,
            intervals=collection["interval_gaps"][:3],
        )
    if collection["review"]["pending"]:
        add(
            "review",
            "context",
            f"Проверьте совпадения без контекста: {collection['review']['pending']}.",
            detail,
            fingerprints=[p["fingerprint"] for p in collection["review"]["examples"][:3]],
        )
    if collection["unconfigured_candidates"]:
        add(
            "review",
            "candidates",
            "Сверьте неподключённые источники из профиля.",
            detail,
            candidates=len(collection["unconfigured_candidates"]),
        )
    query_truncated = False
    if any(s["kind"] in ("search", "search_rss") for s in project["config"]["sources"]):
        stats = performance(db, project, days)
        query_truncated = stats["truncated"]
        for action, message in (
            ("refine", "Уточните запросы с высокой долей шума среди оценённых текстов."),
            ("review_query", "Проверьте запросы без новых публикаций."),
            ("review_examples", "Разметьте примеры для оценки поисковых запросов."),
        ):
            indices = [item["index"] for item in stats["items"] if item["action"] == action]
            if indices:
                add("review", action, message, f"query-performance?days={days}", indices=indices)
    limits = [
        key
        for key, limited in (
            ("retention", collection["retention_limited"]),
            ("runs", collection["runs_truncated"]),
            ("mentions", collection["review"]["truncated"]),
            ("queries", query_truncated),
        )
        if limited
    ]
    findings.sort(key=lambda f: PRIORITIES.index(f["priority"]))
    return {
        "version": project["version"],
        "active": project["active"],
        "as_of": collection["end"],
        "days": days,
        "priority": findings[0]["priority"] if findings else None,
        "risk_status": risk["status"],
        "linked_incident": linked,
        "limits": limits,
        "runs_examined": collection["runs"],
        "mentions_examined": collection["review"]["examined"],
        "workload": queue,
        "findings": findings,
    }


def snapshot(db, project):
    report = project_audit(db, project, 7)
    return {
        "as_of": report["as_of"].astimezone(UTC).isoformat(),
        "days": 7,
        "risk_status": report["risk_status"],
        "limits": report["limits"],
        "total": len(report["findings"]),
        "actions": [{k: f[k] for k in ("priority", "code", "action")} for f in report["findings"][:3]],
    }
