"""Read models for the dashboard, filtered feed and full project export."""

import json
from datetime import UTC, date, datetime, timedelta
from tempfile import SpooledTemporaryFile
from typing import Annotated, Literal

from fastapi import HTTPException, Query
from fastapi.responses import Response, StreamingResponse
from sqlalchemy import text
from starlette.background import BackgroundTask

from .comparison import compare
from .competitive import competitive_report
from .connection_map import connections
from .core import audit, rows, sql
from .discoveries import discoveries, inspect_periods
from .early_warning import recent_warnings
from .expansion import expansion
from .issues import issues
from .project_audit import project_audit
from .propagation import exact_copies
from .quality import quality
from .query_performance import performance
from .reputation import reputation
from .risks import risks
from .stories import stories


def _mention_filters(pid, category, city, sentiment, day):
    clauses = ["project=:pid"]
    params = {"pid": pid}
    if category:
        clauses.append("jsonb_exists(item->'categories',:category)")
        params["category"] = category
    if city:
        clauses.append("jsonb_exists(item->'regions',:city)")
        params["city"] = city
    if sentiment:
        clauses.append("item->>'sentiment'=:sentiment")
        params["sentiment"] = sentiment.lower()
    if day:
        if day == date.max:
            raise HTTPException(422, "Некорректная дата")
        start = datetime.combine(day, datetime.min.time(), UTC)
        clauses.append("created>=:start and created<:end")
        params.update(start=start, end=start + timedelta(days=1))
    return clauses, params


def overview(db, pid, *, examples=False, category="", city="", sentiment="", day=None):
    # One snapshot: the same retained records drive every tile and chart.
    clauses, params = _mention_filters(pid, category, city, sentiment, day)
    predicate = " and ".join(clauses)
    result = dict(
        rows(
            db,
            f"""with posts as materialized (
          select (created at time zone 'UTC')::date as day, created>now()-interval '24 hours' as fresh,
                 item->>'sentiment' as tone, item->>'alert'='true' as alert,
                 jsonb_array_length(item->'events')>0 as event,
                 item->'regions' as regions,item->'categories' as categories
          from ob_mentions where {predicate}
        ), daily as (
          select day as label,count(*) as value,count(*) filter(where tone='negative') as negative,
                 count(*) filter(where tone='positive') as positive from posts group by day
        ), facets as (
          select 'sentiments' as facet,upper(tone) as label,count(*) as value from posts group by tone
          union all
          select 'cities',r,count(*) from posts cross join lateral jsonb_array_elements_text(regions) r group by r
          union all
          select 'categories',c,count(*) from posts cross join lateral jsonb_array_elements_text(categories) c group by c
        ), buckets as (
          select facet,jsonb_agg(jsonb_build_object('label',label,'value',value) order by value desc,label) as items
          from facets group by facet
        )
        select count(*) as mentions,count(*) filter(where event) as events,
          count(*) filter(where alert) as alerts,count(*) filter(where tone='negative') as negative,
          count(*) filter(where fresh) as fresh,
          (select count(*) from ob_runs where project=:pid) as runs,
          coalesce((select jsonb_agg(daily order by label) from daily),'[]') as points,
          coalesce((select jsonb_object_agg(facet,items) from buckets),'{{}}') as facets,
          (select jsonb_agg(sample) from (
             select (created at time zone 'UTC')::date as day,item->>'sentiment' as tone,
                    left(item->>'body',250) as excerpt
             from ob_mentions where {predicate} order by created desc,fingerprint desc limit :cap
          ) sample) as examples
        from posts""",
            cap=10 if examples else 0,
            **params,
        )[0]
    )
    if not examples:
        result.pop("examples")
    return result


def register_reads(router, User, DB, project, limit):
    @router.get("/openbrand/projects/{pid}/connections")
    def connection_map(pid: int, u: User, db: DB, days: int = 7,
                       focus: str | None = Query(None, pattern=r"^[a-z]{4,16}:[a-f0-9]{64}$")):
        if days not in (1, 7, 30):
            raise HTTPException(422, "Выберите период 1, 7 или 30 дней")
        limit(f"ob:connections:{u['id']}", 10, 60)
        return connections(db, project(db, u, pid), days,focus)

    @router.get("/openbrand/projects/{pid}/audit")
    def review_project(pid: int, u: User, db: DB, days: int = Query(7, ge=1, le=30)):
        limit(f"ob:project-audit:{u['id']}", 10, 60)
        return project_audit(db, project(db, u, pid), days)

    @router.get("/openbrand/projects/{pid}/query-performance")
    def query_performance(pid: int, u: User, db: DB, days: int = Query(7, ge=1, le=30)):
        limit(f"ob:query-performance:{u['id']}", 10, 60)
        return performance(db, project(db, u, pid), days)

    @router.get("/openbrand/projects/{pid}/query-suggestions")
    def query_suggestions(pid: int, u: User, db: DB):
        limit(f"ob:expansion:{u['id']}", 10, 60)
        return expansion(db, project(db, u, pid))

    @router.get("/openbrand/projects/{pid}/quality")
    def monitoring_quality(pid: int, u: User, db: DB, days: int = Query(7, ge=1, le=30)):
        limit(f"ob:quality:{u['id']}", 15, 60)
        return quality(db, project(db, u, pid), days)

    @router.get("/openbrand/projects/{pid}/discoveries")
    def observed_discoveries(pid: int, u: User, db: DB, days: int = 7):
        if days not in (1, 7, 30):
            raise HTTPException(422, "Выберите период 1, 7 или 30 дней")
        limit(f"ob:discoveries:{u['id']}", 10, 60)
        return discoveries(db, project(db, u, pid), days)

    @router.get("/openbrand/projects/{pid}/risks")
    def risk_review(pid: int, u: User, db: DB):
        limit(f"ob:risks:{u['id']}", 15, 60)
        return risks(db, project(db, u, pid))

    @router.get("/openbrand/projects/{pid}/issues")
    def recurring_issues(pid: int, u: User, db: DB, days: int = 7):
        if days not in (7, 30):
            raise HTTPException(422, "Выберите период 7 или 30 дней")
        limit(f"ob:issues:{u['id']}", 10, 60)
        return issues(db, project(db, u, pid), days)

    @router.get("/openbrand/projects/{pid}/early-warnings")
    def early_warnings(pid: int, u: User, db: DB):
        limit(f"ob:early-warnings:{u['id']}", 30, 60)
        return recent_warnings(db, project(db, u, pid))

    @router.get("/openbrand/projects/{pid}/reputation")
    def reputation_index(pid: int, u: User, db: DB, days: int = 7):
        if days not in (1, 7, 30):
            raise HTTPException(422, "Выберите период 1, 7 или 30 дней")
        limit(f"ob:reputation:{u['id']}", 15, 60)
        return reputation(db, project(db, u, pid), days)

    @router.get("/openbrand/comparison")
    def comparison(
        u: User, db: DB, ids: Annotated[list[int], Query(min_length=2, max_length=5)], days: int = 7,
        overlap: bool = False,
    ):
        if days not in (1, 7, 30) or len(set(ids)) != len(ids) or not all(0 < i <= 2147483647 for i in ids):
            raise HTTPException(422, "Укажите разные проекты и период 1, 7 или 30 дней")
        limit(f"ob:comparison:{u['id']}", 15, 60)
        return competitive_report(db, [project(db, u, pid) for pid in ids], days, overlap)

    def saved_digests(db, p, period, cap, end=None):
        return (
            sql(
                db,
                """select summary from ob_digests where project=:pid and version=:v
                       and period=:period and period_end>now()-make_interval(days=>:days)
                       and (cast(:until as timestamptz) is null or period_end=:until)
                       order by period_end desc limit :cap""",
                until=end,
                pid=p["id"],
                v=p["version"],
                period=period,
                days=p["config"]["retention"],
                cap=cap,
            )
            .scalars()
            .all()
        )

    @router.get("/openbrand/projects/{pid}/briefing")
    def briefing(pid: int, u: User, db: DB, days: int = 1):
        if days not in (1, 7):
            raise HTTPException(422, "Выберите сутки или семь дней")
        limit(f"ob:briefing:{u['id']}", 10, 60)
        p = project(db, u, pid)
        periods = compare(db, [p], days)
        item = periods["items"][0]
        findings = inspect_periods(db, p, periods["end"], days, item)
        topics = issues(db, p, days, periods=periods)
        if "archive_changed" in (topics["status"], findings["status"]):
            raise HTTPException(409, "Архив изменился. Обновите сводку.")
        return {
            "version": p["version"], "start": periods["start"], "end": periods["end"],
            "current": item["current"], "change": item["change"],
            "stories": findings["stories"][:3], "story_status": findings["status"],
            "issues": topics["items"][:3], "issue_status": topics["status"],
            # The last screening has its own timestamp, independent of the closed period.
            "screening": recent_warnings(db, p)["latest"],
        }

    @router.get("/openbrand/projects/{pid}/digests")
    def digests(pid: int, u: User, db: DB, period: Literal["day", "week"] = "day"):
        limit(f"ob:digests:{u['id']}", 30, 60)
        p = project(db, u, pid)
        summaries = saved_digests(db, p, period, 30)
        return {"version": p["version"], "period": period, "items": summaries}

    @router.get("/openbrand/notifications")
    def notifications(u: User, db: DB):
        limit(f"ob:notifications:{u['id']}", 60, 60)
        return rows(
            db,
            """select n.run, p.id as project, s.config->>'subject' as subject,
                      s.config->>'notify' as kind, (r.result->>'alerts')::int as total,
                      left(a.item->>'body',180) as excerpt, r.created
               from ob_notifications n join ob_runs r on r.id=n.run
               join ob_projects p on p.id=r.project
               join ob_members m on m.org=p.org and m.uid=p.owner
               join ob_strategies s on s.project=p.id and s.version=r.version
               join ob_mentions a on a.project=p.id and a.fingerprint=n.fingerprint
               where p.owner=:uid order by n.run limit 10""",
            uid=u["id"],
        )

    @router.post("/openbrand/notifications/{run}/read")
    def acknowledge(run: int, u: User, db: DB):
        limit(f"ob:read:{u['id']}", 60, 60)
        sql(
            db,
            """delete from ob_notifications n using ob_runs r, ob_projects p, ob_members m
                   where n.run=:run and n.run=r.id and r.project=p.id and p.owner=:uid
                   and m.org=p.org and m.uid=p.owner""",
            run=run,
            uid=u["id"],
        )
        return {"ok": True}

    @router.get("/openbrand/projects/{pid}/stories")
    def story_list(
        pid: int,
        u: User,
        db: DB,
        anchor: str = Query("", pattern="^([a-f0-9]{64})?$"),
        order: Literal["recent", "priority"] = "recent",
    ):
        limit(f"ob:stories:{u['id']}", 20, 60)
        result = stories(db, project(db, u, pid), anchor, order)
        if anchor and not result["items"]:
            raise HTTPException(404, "Сюжет не найден в текущей выборке")
        return result

    @router.get("/openbrand/projects/{pid}/overview")
    def project_overview(
        pid: int, u: User, db: DB,
        category: str = Query("", max_length=180),
        city: str = Query("", max_length=180),
        sentiment: str = Query("", max_length=20),
        day: date | None = None,
    ):
        project(db, u, pid)
        limit(f"ob:overview:{u['id']}", 60, 60)
        return overview(db, pid, category=category, city=city, sentiment=sentiment, day=day)

    @router.get("/openbrand/projects/{pid}/feed")
    def feed(
        pid: int,
        u: User,
        db: DB,
        q: str = Query("", max_length=200),
        category: str = Query("", max_length=180),
        city: str = Query("", max_length=180),
        sentiment: str = Query("", max_length=20),
        day: date | None = None,
        alerts: bool = False,
        fresh: bool = False,
        events: bool = False,
        competitors: bool = False,
        copies: bool = False,
        relevance: Literal["relevant", "irrelevant", "unreviewed"] | None = None,
        query_index: int | None = Query(None, ge=0, le=59),
        version: int | None = Query(None, ge=1, le=2147483647),
        fingerprint: str = Query("", pattern="^([a-f0-9]{64})?$"),
        before: datetime | None = None,
        key: str = Query("", pattern="^([a-f0-9]{64})?$"),
    ):
        project(db, u, pid)
        if bool(before) != bool(key) or (before and not before.tzinfo):
            raise HTTPException(422, "Некорректная позиция в ленте")
        clauses, params = _mention_filters(pid, category, city, sentiment, day)
        if query_index is not None:
            if version is None:
                raise HTTPException(422, "Для поиска по запросу укажите версию стратегии")
            clauses.append("item->'search_origin'->>'query_index'=:idx")
            params["idx"] = str(query_index)
        if relevance:
            clauses.append("item->>'source' like 'https://%'")
            clauses.append("""coalesce((select label from ob_relevance f where
                f.project=ob_mentions.project and f.fingerprint=ob_mentions.fingerprint),'unreviewed')=:label""")
            params["label"] = relevance
        if version is not None:
            clauses.append("version=:version")
            params["version"] = version
        if fingerprint:
            clauses.append("fingerprint=:fingerprint")
            params["fingerprint"] = fingerprint
        if before:
            clauses.append("(created,fingerprint)<(:before,:key)")
            params.update(before=before, key=key)
        if q.strip():
            clauses.append("strpos(lower(item->>'body'),lower(:q))>0")
            params["q"] = q.strip()
        if alerts:
            clauses.append("item->>'alert'='true'")
        if fresh:
            clauses.append("created>now()-interval '24 hours'")
        if events:
            clauses.append("jsonb_array_length(item->'events')>0")
        if competitors:
            clauses.append("jsonb_array_length(item->'competitors')>0")
        result = rows(
            db,
            """select created,fingerprint,item,
               (select i.id from ob_incidents i where i.project=ob_mentions.project
                and i.version=ob_mentions.version and i.fingerprint=ob_mentions.fingerprint
                and i.closed is null limit 1) as incident,
               (select jsonb_build_object('label',f.label,'revision',f.revision) from ob_relevance f
                where f.project=ob_mentions.project and f.fingerprint=ob_mentions.fingerprint) as feedback
               from ob_mentions where """
            + " and ".join(clauses)
            + " order by created desc,fingerprint desc limit 31",
            **params,
        )
        cursor = None
        if len(result) > 30:
            cursor = {"before": result[29]["created"], "key": result[29]["fingerprint"]}
        page = {"items": result[:30], "next": cursor}
        if copies:
            page["copies"] = exact_copies(db, pid, [r["fingerprint"] for r in page["items"]])
        return page

    @router.get("/openbrand/projects/{pid}/report/{fmt}")
    def document(
        pid: int,
        fmt: Literal["pdf", "xlsx", "docx"],
        u: User,
        db: DB,
        period: Literal["all", "day", "week"] = "all",
        period_end: date | None = None,
        version: int | None = Query(None, ge=1, le=2147483647),
    ):
        from .brand_reports import MIME, render

        p = project(db, u, pid)
        if version is not None and version != p["version"]:
            raise HTTPException(409, "Версия изменилась. Откройте архив заново.")
        if period_end and (period == "all" or version is None):
            raise HTTPException(422, "Укажите версию и тип сводки")
        limit(f"ob:report:{u['id']}", 6, 60)
        if period == "all":
            data = overview(db, pid, examples=True)
        else:
            end = datetime.combine(period_end, datetime.min.time(), UTC) if period_end else None
            summaries = saved_digests(db, p, period, 1, end)
            if not summaries:
                raise HTTPException(404, "Сводка за этот период ещё не сформирована")
            data = summaries[0]
        audit(db, u["id"], "ob.report." + fmt, pid)
        suffix = f"-{data['start'][:10]}" if period_end else ""
        name = f"openbrand-{pid}-v{p['version']}-{period}{suffix}.{fmt}"
        return Response(
            render(p, period, data, fmt),
            media_type=MIME[fmt],
            headers={"Content-Disposition": f'attachment; filename="{name}"'},
        )

    @router.get("/openbrand/projects/{pid}/report")
    def report(pid: int, u: User, db: DB):
        p = project(db, u, pid)
        limit(f"ob:report:{u['id']}", 6, 60)
        audit(db, u["id"], "ob.report", pid)
        config, version = p["config"], p["version"]
        plain = config["report"] == "text"
        suffix = "txt" if plain else "json"
        name = f"openbrand-{pid}-v{version}.{suffix}"
        # Spool in batches so slow downloads don't hold a DB transaction open.
        file = SpooledTemporaryFile(max_size=1_048_576)  # noqa: SIM115 - closed after streaming

        def write(value):
            file.write(value.encode("utf-8"))

        def encode(value):
            return json.dumps(value, ensure_ascii=False)

        try:
            if plain:
                write(f"{config['subject']} · Версия {version}\n\n")
            else:
                write('{"config":' + encode(config) + ',"version":' + str(version) + ',"mentions":[')
            totals = {"mentions": 0, "events": 0, "alerts": 0, "negative": 0}
            statement = text("""select created,item from ob_mentions where project=:id
                              order by created desc,fingerprint desc""").execution_options(yield_per=100)
            with db.execute(statement, {"id": pid}) as result:
                for created, item in result:
                    if plain:
                        write(
                            f"{created.isoformat()} · {item['sentiment']}\n{item['body']}\n{item['link']}\n\n"
                        )
                    else:
                        if totals["mentions"]:
                            write(",")
                        write(encode({"created": created.isoformat(), "item": item}))
                    totals["mentions"] += 1
                    totals["events"] += bool(item["events"])
                    totals["alerts"] += item["alert"]
                    totals["negative"] += item["sentiment"] == "negative"
            if plain:
                write(
                    f"Всего: {totals['mentions']}. События: {totals['events']}. Негатив: {totals['negative']}."
                )
            else:
                write('],"totals":' + encode(totals) + "}")
            length = file.tell()
            file.seek(0)
        except Exception:
            file.close()
            raise
        return StreamingResponse(
            iter(lambda: file.read(65536), b""),
            media_type="text/plain" if plain else "application/json",
            headers={"Content-Disposition": f'attachment; filename="{name}"', "Content-Length": str(length)},
            background=BackgroundTask(file.close),
        )
