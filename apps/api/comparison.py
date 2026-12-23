"""Observed project mentions, not an estimate of audience or market share."""

from datetime import UTC, timedelta
from math import ceil

from .core import rows, sql


def compare(db, projects, days):
    end = sql(db, "select date_trunc('day',now(),'UTC')").scalar_one().astimezone(UTC)
    span = timedelta(days=days)
    start = end - span
    params = {
        "ids": [p["id"] for p in projects],
        "versions": [p["version"] for p in projects],
        "first": start - span,
        "start": start,
        "end": end,
    }
    data = rows(
        db,
        """
        with chosen as (
          select s.project,s.version,s.created as since,(s.config->>'interval')::int as minutes
          from ob_strategies s join unnest(cast(:ids as int[]),cast(:versions as int[]))
            c(project,version) using(project,version)
        ), posts as (
          select m.project,(m.created at time zone 'UTC')::date as day,
                 count(*) as total, count(*) filter(where m.item->>'sentiment'='negative') as negative,
                 count(*) filter(where m.item->>'sentiment'='positive') as positive,
                 count(*) filter(where m.item->>'sentiment'='neutral') as neutral
          from ob_mentions m join chosen using(project,version)
          where m.created>=:first and m.created<:end and m.item->>'source' like 'https://%'
          group by 1,2
        ), runs as (
          select r.project, r.created>=:start as current_period, count(*) as runs,
            array_agg(distinct (r.created at time zone 'UTC')::date)
              filter(where r.result->'signal'->>'status' != 'incomplete') as observed,
            count(distinct floor(extract(epoch from
                (r.created - case when r.created>=:start then :start else :first end))/(60*c.minutes))) as slots,
            bool_and(coalesce(r.result->'signal'->>'status' in ('warming_up','evaluated'),false)) as healthy
          from ob_runs r join chosen c using(project,version)
          where r.created>=:first and r.created<:end and not r.trial and r.result ? 'signal'
          group by 1,2
        )
        select c.project,c.since,period.current_period,r.runs,r.slots,r.healthy,r.observed,
               p.day,p.total,p.negative,p.positive,p.neutral
        from chosen c cross join (values(true),(false)) period(current_period)
        left join runs r on r.project=c.project and r.current_period=period.current_period
        left join posts p on p.project=c.project and
             (p.day>=cast(:start_day as date))=period.current_period
        """,
        start_day=start.date(),
        **params,
    )
    by_period = {}
    for row in data:
        _, points = by_period.setdefault((row["project"], row["current_period"]), (row, {}))
        if row["day"]:
            points[row["day"]] = row

    def summary(project, current):
        config = project["config"]
        first = start if current else start - span
        info, points = by_period[project["id"], current]
        required = ceil(days * 1440 / config["interval"])
        complete = (
            info["healthy"]
            and info["slots"] == required
            and info["since"] <= first
            and config["retention"] > (days if current else 2 * days)
            and config["interval"] <= days * 1440
        )
        totals = {k: sum(r[k] for r in points.values()) for k in ("total", "negative", "positive", "neutral")}
        total = totals["total"]
        return {
            **totals,
            "other": total - totals["negative"] - totals["positive"] - totals["neutral"],
            "negative_share": totals["negative"] / total if total else None,
            "runs": info["runs"] or 0,
            "coverage": "complete" if complete else "partial" if info["runs"] else "no_runs",
        }

    items = []
    for project in projects:
        current, previous = summary(project, True), summary(project, False)
        info, points = by_period[project["id"], True]
        observed = set(info["observed"] or [])
        timeline = []
        for i in range(days):
            day = start.date() + timedelta(days=i)
            point = points.get(day, {})
            default = 0 if day in observed else None
            timeline.append(
                {
                    "day": day,
                    "observed": day in observed,
                    "total": point.get("total", default),
                    "negative": point.get("negative", default),
                    "positive": point.get("positive", default),
                }
            )
        change = None
        if current["coverage"] == previous["coverage"] == "complete":
            change = {k: current[k] - previous[k] for k in ("total", "negative", "positive", "neutral")}
        items.append(
            {
                "id": project["id"],
                "subject": project["config"]["subject"],
                "version": project["version"],
                "current": current,
                "previous": previous,
                "change": change,
                "timeline": timeline,
            }
        )
    total = sum(i["current"]["total"] for i in items)
    previous_total = sum(i["previous"]["total"] for i in items)
    observed_all = all(i["current"]["runs"] for i in items)
    comparable = all(i["change"] is not None for i in items)
    for item in items:
        item["share"] = item["current"]["total"] / total if total and observed_all else None
        item["share_change_pp"] = (
            round(100 * (item["share"] - item["previous"]["total"] / previous_total), 4)
            if comparable and total and previous_total
            else None
        )
    sources = [
        {
            (s["kind"], s["url"])
            for s in p["config"]["sources"]
            if s["kind"] != "file" and s["approved"] and not s["auth_required"]
        }
        for p in projects
    ]
    warnings = []
    if any(s != sources[0] for s in sources):
        warnings.append("different_sources")
    if any(i["current"]["coverage"] != "complete" for i in items):
        warnings.append("incomplete_coverage")
    if len({p["config"]["interval"] for p in projects}) > 1:
        warnings.append("different_intervals")
    return {"start": start, "end": end, "days": days, "total": total, "warnings": warnings, "items": items}
