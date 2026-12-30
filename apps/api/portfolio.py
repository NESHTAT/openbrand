"""Live cross-project triage from a single permission-scoped database snapshot."""

from typing import Annotated, Literal

from fastapi import HTTPException, Query

from .core import rows

VISIBLE = """from ob_projects p join ob_members m on m.org=p.org and m.uid=p.owner
    join ob_strategies s on s.project=p.id and s.version=p.version
    join users t on t.id=p.owner
    left join ob_project_access a on a.project=p.id and a.uid=:uid and a.token is null
    where p.owner=:uid or (a.uid is not null and not t.blocked and not t.pending)"""

SUMMARY = (
    """with visible as (
    select p.id,p.version,p.active,p.failures,p.owner,s.config->>'subject' as subject,
           (s.config->>'interval')::int as minutes,coalesce(a.access,'owner') as access
    """
    + VISIBLE
    + """
), selected as (
    select * from visible where :all_ids or id=any(cast(:ids as int[]))
), cases as (
    select i.id,i.project,v.subject,i.title,i.status,i.due,i.responded,
           i.responded is null and i.due<statement_timestamp() as overdue,
           coalesce(not u.blocked and not u.pending and u.role in ('super','admin','manager','analyst')
             and (u.id=v.owner or g.access='operator'),false) as available,
           coalesce(i.assignee=:uid,false) as assigned_to_me
    from selected v join ob_incidents i on i.project=v.id and i.closed is null
    left join users u on u.id=i.assignee
    left join ob_project_access g on g.project=i.project and g.uid=i.assignee and g.token is null
), workload as (
    select project,count(*) as incidents,count(*) filter(where overdue) as overdue,
           count(*) filter(where assigned_to_me and available) as mine,
           min(due) filter(where responded is null) as earliest_due,
           count(*) filter(where not available) as needs_assignment
    from cases group by project
), tickets as (
    select id,project,subject,title,status,due,responded,overdue,available,
           assigned_to_me and available as mine
    from cases where :queue='all' or (:queue='mine' and assigned_to_me and available)
        or (:queue='overdue' and overdue) or (:queue='unassigned' and not available)
        or (:queue='working' and status='working')
), ticket_page as (
    select * from tickets order by overdue desc,available,responded is not null,due,id
    limit :size offset :offset
), live as (
    select v.id,v.subject,v.version,v.active,v.access,
           coalesce(q.incidents,0) as incidents,coalesce(q.overdue,0) as overdue,
           coalesce(q.needs_assignment,0) as needs_assignment,coalesce(q.mine,0) as mine,q.earliest_due,
           r.id as run,r.created as last_run,c.id as incident,c.status as incident_status,
           case when not v.active then 'paused'
                when v.failures>0 or r.created<statement_timestamp()-make_interval(secs=>v.minutes*90)
                    then 'collection_gap'
                when r.id is null then 'no_runs' else r.state end as state,
           r.kinds,r.story_level
    from selected v
    left join workload q on q.project=v.id
    left join lateral (
        select id,created,coalesce(result->'signal'->>'status','incomplete') as state,
               coalesce(result->'signal'->'kinds','[]'::jsonb) as kinds,
               case when result->'early_warning'->'items' @> '[{"level":"escalate"}]'::jsonb then 'escalate'
                    when result->'early_warning'->'items' @> '[{"level":"watch"}]'::jsonb then 'watch' end as story_level
        from ob_runs where project=v.id and version=v.version and not trial and result ? 'signal'
        order by id desc limit 1
    ) r on true
    left join lateral (
        select id,status from ob_incidents i where i.project=v.id and i.version=v.version
        and (i.run=r.id or i.id=(select incident from ob_incident_matches where run=r.id))
        order by (i.closed is null) desc,id desc limit 1
    ) c on r.id is not null
), classified as (
    select *,coalesce(state='evaluated' and (incident is null or incident_status='open')
        and (story_level is not null or kinds<>'[]'::jsonb),false) as signal
    from live
), ranked as (
    select *,case when overdue>0 then 1
                  when signal and story_level='escalate' then 2
                  when needs_assignment>0 then 3
                  when signal then 4
                  when state in ('collection_gap','incomplete','irregular_interval') then 5
                  when earliest_due is not null then 6
                  when state<>'evaluated' then 7
                  else 8 end as rank
    from classified
), filtered as (
    select * from ranked where :focus='all' or (:focus='urgent' and rank<=2)
        or (:focus='mine' and mine>0) or (:focus='active' and active)
        or (:focus='signals' and signal) or (:focus='overdue' and overdue>0)
        or (:focus='unassigned' and needs_assignment>0)
        or (:focus='gaps' and state in ('collection_gap','incomplete','irregular_interval'))
), page as (
    select * from filtered order by rank,earliest_due nulls last,id limit :size offset :offset
)
select statement_timestamp() as as_of,count(*) as projects,count(*) filter(where active) as active,
       count(*) filter(where rank<=2) as urgent,count(*) filter(where signal) as signals,
       count(*) filter(where state in ('collection_gap','incomplete','irregular_interval')) as gaps,
       count(*) filter(where state<>'evaluated') as unevaluated,
       coalesce(sum(incidents),0)::bigint as incidents,coalesce(sum(overdue),0)::bigint as overdue,
       coalesce(sum(mine),0)::bigint as mine,coalesce(sum(needs_assignment),0)::bigint as needs_assignment,
        (select count(*) from filtered) as matched,
        (select count(*) from tickets) as ticket_count,
        (select count(*) from cases where status='working') as working,
        (select jsonb_agg(ticket_page order by overdue desc,available,responded is not null,due,id)
         from ticket_page) as tickets,
       (select jsonb_agg(page order by rank,earliest_due nulls last,id) from page) as items
from ranked"""
)

NEXT = {
    1: ("urgent", "Проверьте просроченные инциденты.", "incidents?overdue=true"),
    2: ("urgent", "Проверьте растущий негативный сюжет.", "risks"),
    3: ("attention", "Назначьте ответственных.", "incidents"),
    4: ("attention", "Проверьте сигнал последнего сбора.", "risks"),
    5: ("attention", "Проверьте полноту и расписание сбора.", "quality"),
    6: ("review", "Проверьте срок первой реакции.", "incidents?state=open"),
    7: ("review", "Проверьте готовность мониторинга.", "audit"),
    8: (None, None, "audit"),
}


def register(router, User, DB, limit):
    @router.get("/openbrand/portfolio")
    def portfolio(
        u: User,
        db: DB,
        ids: Annotated[list[int] | None, Query(max_length=30)] = None,
        focus: Literal["all", "urgent", "mine", "active", "signals", "overdue", "gaps", "unassigned"] = "all",
        queue: Literal["off", "all", "mine", "overdue", "unassigned", "working"] = "off",
        size: int = Query(20, ge=1, le=50),
        offset: int = Query(0, ge=0, le=2147483647),
    ):
        limit(f"ob:portfolio:{u['id']}", 20, 60)
        if ids and (len(ids) != len(set(ids)) or not all(0 < i <= 2147483647 for i in ids)):
            raise HTTPException(422, "Укажите разные проекты")
        summary = dict(
            rows(
                db,
                SUMMARY,
                uid=u["id"],
                ids=ids or [],
                all_ids=ids is None,
                focus=focus,
                queue=queue,
                size=size,
                offset=offset,
            )[0]
        )
        if ids and summary["projects"] != len(ids):
            raise HTTPException(404, "Проект не найден")
        items = summary.pop("items") or []
        matched = summary.pop("matched")
        stamp = summary.pop("as_of")
        tickets = summary.pop("tickets") or []
        ticket_count = summary.pop("ticket_count")
        working = summary.pop("working")
        for item in items:
            rank = item.pop("rank")
            priority, action, path = NEXT[rank]
            if rank in (2, 4) and item["incident"]:
                path = f"incidents/{item['incident']}"
            if not item["signal"]:
                item.update(kinds=[], story_level=None)
            base = f"/api/v1/openbrand/projects/{item['id']}"
            item.update(priority=priority, action=action, detail=f"{base}/{path}", audit=f"{base}/audit")
            if item["mine"]:
                item["my_queue"] = f"{base}/incidents?mine=true"
            if item["signal"]:
                item["signal_detail"] = (f"{base}/incidents/{item['incident']}"
                                         if item["incident"] else f"{base}/risks")
        return {
            "as_of": stamp,
            "summary": summary,
            "working": working,
            "tickets": tickets,
            "ticket_count": ticket_count,
            "focus": focus,
            "matched": matched,
            "items": items,
            "next_offset": offset + size if offset + size < matched else None,
        }
