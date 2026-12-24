"""Read-only, evidence-backed recommendations for the active strategy version."""

from collections import Counter

from openbrand_core.storage.database import rows

_FILTERS = {
    "identity": "Проверьте варианты названия и бренды в стратегии.",
    "context": "Проверьте, не слишком ли узко заданы темы и регионы.",
    "queries": "Сопоставьте поисковые фразы с формулировками в публикациях.",
    "excluded": "Проверьте, не отсекают ли исключения нужные публикации.",
    "language": "Сверьте языки источников с языками проекта.",
}


def recommendations(db, project):
    config = project["config"]
    runs = rows(
        db,
        """select id,created,result->'sources' as sources,
                  (result->>'total')::int as total,(result->>'duplicates')::int as duplicates,
                  (result->>'processed')::int as processed,(result->>'relevant')::int as relevant,
                  result->'rejected' as rejected,(result->>'budget_limited')::boolean as limited
             from ob_runs where project=:pid and version=:version and not trial
              and exists (select 1 from jsonb_array_elements(result->'sources') s
                          where s->>'kind'<>'file')
             order by id desc limit 20""",
        pid=project["id"],
        version=project["version"],
    )
    items = []

    def suggest(code, message, evidence, **metrics):
        items.append(
            {"code": code, "message": message, "run_ids": [r["id"] for r in evidence], "metrics": metrics}
        )

    # A deferred retry is not a new failure. Stop counting at the most recent success.
    for slot, source in enumerate(config["sources"]):
        failed = []
        for run in runs:
            check = next((s for s in run["sources"] if s.get("slot") == slot), None)
            if not check or check["status"] == "verified":
                break
            if check["status"] == "error":
                failed.append(run)
        if len(failed) >= 2:
            suggest(
                "check_source",
                "Проверьте доступность источника и условия доступа.",
                failed,
                slot=slot,
                url=source["url"],
                failures=len(failed),
            )

    limited = [r for r in runs if r["limited"]]
    if len(limited) >= 2 and config["budget"] < 500:
        suggest(
            "increase_budget",
            "Лимит обработки оставил новые тексты без проверки.",
            limited,
            current=config["budget"],
            suggested=min(500, config["budget"] * 2),
        )

    # Only count runs with measured rejections, not historical rows missing the breakdown.
    measured = [r for r in runs if r["rejected"] is not None and r["processed"]]
    processed = sum(r["processed"] for r in measured)
    if len(measured) >= 3 and processed >= 20:
        rejected = Counter()
        for run in measured:
            rejected.update(run["rejected"])
        for reason, message in _FILTERS.items():
            if rejected[reason] * 2 > processed:
                suggest("review_" + reason, message, measured, rejected=rejected[reason], processed=processed)

    # Don't slow down collection while new records are being skipped or feeds are failing.
    recent = runs[:3]
    if (
        len(recent) == 3
        and config["interval"] < 43200
        and not limited
        and all(
            r["total"] >= 10
            and r["duplicates"] * 10 >= r["total"] * 9
            and not r["relevant"]
            and all(s["status"] == "verified" for s in r["sources"])
            for r in recent
        )
    ):
        suggest(
            "increase_interval",
            "Три сбора подряд дали в основном повторы без новых совпадений.",
            recent,
            current=config["interval"],
            suggested=min(43200, config["interval"] * 2),
            duplicates=sum(r["duplicates"] for r in recent),
            total=sum(r["total"] for r in recent),
        )

    return {
        "version": project["version"],
        "runs": len(runs),
        "from": runs[-1]["created"] if runs else None,
        "to": runs[0]["created"] if runs else None,
        "items": items,
    }
