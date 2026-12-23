"""Observed changes around an approved optimization; no causal attribution."""

from datetime import UTC, timedelta
from math import ceil

from .core import rows


def period(db, pid, version, start, end, interval, available):
    item = dict(
        rows(
            db,
            """with runs as (
        select count(*) as runs,
               count(distinct floor(extract(epoch from (created-:start))/(:minutes*60))) as slots,
               count(*) filter(where coalesce(result->'signal'->>'status','') not in
                 ('initial','warming_up','evaluated','recovery')) as incomplete,
               sum((result->>'relevant')::int) as accepted
        from ob_runs where project=:pid and version=:v and not trial and result ? 'signal'
          and created>=:start and created<:end
    ), posts as (
        select count(*) as total,count(f.label) as reviewed,
               count(*) filter(where f.label='relevant') as relevant,
               count(*) filter(where f.label='irrelevant') as irrelevant
        from ob_mentions m left join ob_relevance f using(project,fingerprint)
        where project=:pid and version=:v and created>=:start and created<:end
          and item->>'source' like 'https://%'
    ) select * from runs cross join posts""",
            pid=pid,
            v=version,
            start=start,
            end=end,
            minutes=interval,
        )[0]
    )
    minutes = (end - start).total_seconds() / 60
    needed = ceil(minutes / interval)
    complete = (
        available
        and interval <= minutes
        and item["slots"] == needed
        and not item["incomplete"]
        and item["accepted"] == item["total"]
    )
    total, reviewed = item["total"], item["reviewed"]
    return dict(
        item,
        version=version,
        start=start,
        end=end,
        expected_slots=needed,
        complete=complete,
        reviewed_share=reviewed / total if total else None,
        relevant_share=item["relevant"] / reviewed if reviewed else None,
        unreviewed=total - reviewed,
    )


def outcome(db, project, days):
    pid, version = project["id"], project["version"]
    result = {"version": version, "days": days, "before": None, "after": None, "change": None}
    info = rows(
        db,
        """select s.created as applied,o.started,prev.created as since,now() as observed
        from ob_optimizations o join ob_strategies s using(project,version)
        join ob_strategies prev on prev.project=o.project and prev.version=o.version-1
        where o.project=:pid and o.version=:v""",
        pid=pid,
        v=version,
    )
    if not info:
        return dict(result, status="not_optimized")
    meta = info[0]
    span = timedelta(days=days)
    applied = meta["applied"].astimezone(UTC)
    config = project["config"]
    earliest = max(meta["since"], meta["observed"] - timedelta(days=config["retention"]))
    before = result["before"] = period(
        db, pid, version - 1, applied - span, applied, config["interval"], applied - span >= earliest
    )
    if not meta["started"]:
        return dict(result, status="awaiting_start")
    start = meta["started"].astimezone(UTC)
    result.update(started=start, ready_at=start + span)
    if meta["observed"] < start + span:
        return dict(result, status="collecting")
    after = result["after"] = period(
        db, pid, version, start, start + span, config["interval"], start >= earliest
    )
    if not before["complete"] or not after["complete"]:
        return dict(result, status="incomplete_coverage")
    if any(p["reviewed"] < 5 or p["reviewed"] * 2 < p["total"] for p in (before, after)):
        return dict(result, status="insufficient_reviews")
    change = {k: after[k] - before[k] for k in ("total", "relevant", "irrelevant")}
    change["relevant_pp"] = round(100 * (after["relevant_share"] - before["relevant_share"]), 2)
    # Bound the difference under every assignment of the remaining labels.
    low = after["relevant"] / after["total"] - (before["relevant"] + before["unreviewed"]) / before["total"]
    high = (after["relevant"] + after["unreviewed"]) / after["total"] - before["relevant"] / before["total"]
    change["direction"] = (
        "higher" if low > 0 else "lower" if high < 0 else "uncertain" if low != high else "unchanged"
    )
    change["range_pp"] = [round(low * 100, 2), round(high * 100, 2)]
    return dict(result, status="evaluated", change=change)
