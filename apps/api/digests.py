"""Closed UTC calendar periods. Never send texts to a model for a digest."""

import json
import logging
import re
from datetime import UTC, timedelta

from openbrand_core.storage.database import rows, sql

from .discoveries import digest_discoveries
from .project_audit import snapshot
from .propagation import hostname


def metrics(db, pid, version, start, end, interval):
    params = {"pid": pid, "v": version, "start": start, "end": end}
    posts = (
        sql(
            db,
            """with posts as materialized (
                select item->>'sentiment'='negative' as negative, item->'events' as events,
                       item->>'source' as source,fingerprint
                from ob_mentions where project=:pid and version=:v and created>=:start and created<:end
                  and item->>'source' like 'https://%'
            ), feeds as (
                select source,count(*) as total,count(*) filter(where negative) as negative,
                       min(fingerprint) filter(where negative) as sample
                from posts group by source order by negative desc,source limit 10
            ), topics as (
                select label,count(*) as total,count(*) filter(where negative) as negative
                from posts cross join lateral jsonb_array_elements_text(events) label
                group by label order by total desc,label limit 5
            )
            select count(*) as mentions,count(*) filter(where negative) as negative,
                   coalesce((select jsonb_agg(feeds) from feeds),'[]') as feeds,
                   coalesce((select jsonb_agg(topics order by total desc,label) from topics),'[]') as events
            from posts""",
            **params,
        )
        .mappings()
        .one()
    )
    runs = rows(
        db,
        """select id,created,result->'signal'->>'status' as status,
                   result->'signal'->'kinds' as kinds,
                   result->'early_warning'->>'status' as review,
                   result->'early_warning'->'items'->0->>'level' as level
            from ob_runs where project=:pid and version=:v and created>=:start and created<:end
              and not trial and exists (select 1 from jsonb_array_elements(result->'sources') s
                                       where s->>'kind'<>'file')
            order by id desc""",
        **params,
    )
    slots = {
        int((r["created"] - start).total_seconds() // (60 * interval))
        for r in runs
        if r["status"] not in (None, "incomplete", "irregular_interval", "recovery", "initial")
    }
    expected = (end - start).total_seconds() / (60 * interval)
    complete = (
        expected >= 1
        and len(slots) >= expected
        and all(r["status"] in ("warming_up", "evaluated") for r in runs)
    )
    signals = [{"run": r["id"], "kinds": r["kinds"]} for r in runs if r["kinds"]]
    alerts = [{"run": r["id"], "level": r["level"]} for r in runs
              if r["review"] == "evaluated" and r["level"] in ("watch", "escalate")]
    alerts.sort(key=lambda a: a["level"] != "escalate")
    return {
        **posts,
        "runs": len(runs),
        "coverage": "complete" if complete else "partial" if runs else "no_runs",
        "signal_runs": len(signals),
        "recent_signals": signals[:5],
        "warning_runs": len(alerts),
        "reviewed_runs": sum(r["review"] == "evaluated" for r in runs),
        "warnings": alerts[:5],
        "negative_shifts": sum("negative_shift" in s["kinds"] for s in signals),
    }


def briefing(pid, version, data, prior):
    """Rank observed changes, never infer an incident or a cause from counts."""
    current = {row["source"]: row for row in data["feeds"]}
    previous = {row["source"]: row for row in prior["feeds"]} if prior else {}
    drivers = []
    for source in sorted(current.keys() | previous.keys()):
        row = current.get(source, {})
        negative = row.get("negative", 0)
        change = negative - previous.get(source, {}).get("negative", 0) if prior else None
        if not negative and not change:
            continue
        sample = row.get("sample")
        evidence = None
        if sample and re.fullmatch("[a-f0-9]{64}", sample):
            evidence = f"/api/v1/openbrand/projects/{pid}/feed?version={version}&fingerprint={sample}"
        drivers.append({"source": source, "host": hostname(source), "negative": negative,
                        "change": change, "evidence": evidence})
    drivers.sort(key=lambda d: (-abs(d["change"] or 0), -d["negative"]))
    actions = []
    urgent = any(a["level"] == "escalate" for a in data["warnings"])
    if urgent:
        actions.append("Передайте ускоряющийся негативный сюжет ответственному за коммуникации для проверки.")
    if data["coverage"] != "complete":
        actions.append("Проверьте расписание и доступность источников: наблюдение неполное.")
    if data["warning_runs"] and not urgent:
        actions.append("Сверьте даты и первоисточники сообщений по растущему негативному сюжету.")
    if data["negative_shifts"]:
        actions.append("Проверьте публикации из сборов с ростом доли негатива.")
    elif data["signal_runs"]:
        actions.append("Уточните повод всплеска упоминаний. Рост объёма сам по себе не означает негатив.")
    increased = prior is not None and data["negative"] > prior["negative"]
    if increased and drivers:
        lead = max(drivers, key=lambda d: d["change"])
        if lead["host"] and lead["change"] > 0:
            actions.append(f"Проверьте тексты из ленты {lead['host']}: негативные {lead['change']:+d}.")
    if data["runs"] and not data["reviewed_runs"]:
        actions.append("Проверьте интервал сбора: за период нет сопоставимых оценок ускорения сюжетов.")
    if not actions:
        actions.append("Продолжайте наблюдение по расписанию.")
    if urgent:
        priority = "escalate"
    elif data["warning_runs"] or data["signal_runs"] or increased:
        priority = "review"
    elif data["coverage"] != "complete":
        priority = "coverage"
    else:
        priority = "routine"
    count = data["mentions"]
    share = data["negative"] / count if count else None
    change_pp = None
    if share is not None and prior and prior["mentions"]:
        change_pp = round(100 * (share - prior["negative"] / prior["mentions"]), 2)
    labels = {"escalate": "Передать на проверку", "review": "Проверить изменения",
              "coverage": "Восстановить наблюдение", "routine": "Плановое наблюдение"}
    headline = labels[priority] + "."
    if data["warning_runs"]:
        headline += f" Сборов с предупреждениями по сюжетам: {data['warning_runs']}."
    if change_pp is not None:
        headline += f" Изменение доли негатива: {change_pp:+g} п. п."
    if data["runs"] and data["reviewed_runs"] < data["runs"]:
        headline += f" Ускорение сюжетов оценено в {data['reviewed_runs']} из {data['runs']} сборов."
    return {"priority": priority, "headline": headline, "actions": actions[:4], "sources": drivers[:3],
            "negative_share": share, "change_pp": change_pp}


def describe(data, change):
    if data["coverage"] == "no_runs":
        return "Плановых сборов за период нет. Оценить динамику нельзя."
    lines = []
    if data["coverage"] == "partial":
        lines.append("Данные за период неполные.")
    lines.append(f"Новых упоминаний: {data['mentions']}, из них негативных: {data['negative']}.")
    if change is not None:
        lines.append(
            f"Изменение к прошлому периоду: упоминания {change['mentions']:+d}, "
            f"негативные {change['negative']:+d}."
        )
    if data["events"]:
        labels = [f"«{e['label']}» — {e['total']}" for e in data["events"][:3]]
        lines.append("Частые маркеры событий: " + ", ".join(labels) + ".")
    if data["signal_runs"]:
        lines.append(f"Сборов с сигналами для проверки: {data['signal_runs']}.")
    return " ".join(lines)


def generate(db, project, period, end, now):
    span = timedelta(days=1 if period == "day" else 7)
    start = end - span
    pid, version = project["id"], project["version"]
    config = project["config"]
    earliest = max(project["strategy_created"], now - timedelta(days=config["retention"]))
    data = metrics(db, pid, version, start, end, config["interval"])
    if start < earliest and data["coverage"] == "complete":
        data["coverage"] = "partial"
    previous = None
    comparable = None
    if data["coverage"] == "complete" and start - span >= earliest:
        prior = metrics(db, pid, version, start - span, start, config["interval"])
        if prior["coverage"] == "complete":
            previous = {k: data[k] - prior[k] for k in ("mentions", "negative")}
            comparable = prior
    brief = briefing(pid, version, data, comparable)
    findings = digest_discoveries(db, project, end, span.days, data, comparable)
    if findings["candidates"] and len(brief["actions"]) < 4:
        brief["actions"].append("Сверьте контекст сравнений перед добавлением новых конкурентов.")
    data.pop("feeds")
    return {
        **data,
        "brief": brief,
        "discoveries": findings,
        "start": start.isoformat(),
        "end": end.isoformat(),
        "change": previous,
        "text": describe(data, previous),
    }


def refresh_digests(engine):
    with engine.begin() as db:
        sql(
            db,
            """delete from ob_digests d using ob_projects p, ob_strategies s
                  where p.id=d.project and s.project=p.id and s.version=p.version
                  and d.period_end<=now()-make_interval(days=>cast(s.config->>'retention' as int))""",
        )
        # A collection also locks the project. Skip it until its data has committed.
        due = rows(
            db,
            """select p.id,p.version,p.active,p.failures,s.created as strategy_created,s.config,
                   t.period,t.period_end,now() as stamp
            from ob_projects p join ob_strategies s on s.project=p.id and s.version=p.version
            join users u on u.id=p.owner
            left join ob_digest_schedule cfg on cfg.project=p.id
            cross join (values ('day',date_trunc('day',now(),'UTC')),
                               ('week',date_trunc('week',now(),'UTC'))) t(period,period_end)
            where p.active and not u.blocked and not u.pending
              and (cfg.project is null or now()>=t.period_end+make_interval(mins=>
                   case when t.period='day' then cfg.day_minute else cfg.week_minute end))
              and u.role in ('super','admin','analyst','manager')
              and s.created<t.period_end
              and t.period_end>now()-make_interval(days=>cast(s.config->>'retention' as int))
              and not exists(select 1 from ob_digests d where d.project=p.id and d.version=p.version
                             and d.period=t.period and d.period_end=t.period_end)
            order by p.id,t.period limit 10 for update of p skip locked""",
        )
        for project in due:
            period, end = project["period"], project["period_end"].astimezone(UTC)
            summary = generate(db, project, period, end, project["stamp"])
            if period == "day":
                try:
                    with db.begin_nested():
                        summary["audit"] = snapshot(db, project)
                except Exception:
                    logging.getLogger(__name__).exception("Project audit failed for project %s", project["id"])
                    summary["audit"] = {"status": "unavailable", "actions": []}
            sql(
                db,
                """insert into ob_digests(project,version,period,period_end,summary)
                      values(:pid,:v,:period,:end,cast(:summary as jsonb)) on conflict do nothing""",
                pid=project["id"],
                v=project["version"],
                period=period,
                end=end,
                summary=json.dumps(summary),
            )
