"""Human review of project evidence. The first-response clock never resets."""

from typing import Annotated, Literal

from fastapi import HTTPException, Query
from pydantic import Field, StringConstraints, model_validator

from openbrand_core.search.strategy import Strict

from .core import audit, rows, sql

Uid = Annotated[int, Field(gt=0, le=2147483647)]
Key = Annotated[int, Field(gt=0, le=9223372036854775807)]
Title = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=180, pattern=r"^[^\x00]+$")
]
BASE = "/openbrand/projects/{pid}/incidents"


class NewIncident(Strict):
    version: Uid
    title: Title
    fingerprint: str | None = Field(default=None, pattern=r"^[a-f0-9]{64}$")
    run: Key | None = None
    assignee: Uid | None = None
    response_minutes: int = Field(default=60, ge=1, le=10080)
    remind_minutes: int = Field(default=15, ge=0, le=1440)

    @model_validator(mode="after")
    def evidence(self):
        if (self.run is None) == (self.fingerprint is None):
            raise ValueError("Укажите одну публикацию или один сбор с сигналом")
        return self


class Decision(Strict):
    revision: Uid
    action: Literal["assign", "start", "resolve", "dismiss"]
    assignee: Uid | None = None
    note: str = Field(default="", max_length=1000, pattern=r"^[^\x00]*$")

    @model_validator(mode="after")
    def validate_action(self):
        if (self.action == "assign") != (self.assignee is not None):
            raise ValueError("Укажите участника только для назначения")
        if self.action in ("resolve", "dismiss") and not self.note.strip():
            raise ValueError("Опишите результат проверки")
        return self


CARD = """select i.*,coalesce(i.responded,statement_timestamp())>i.due as missed_deadline,
          i.responded is null and statement_timestamp()>i.due as overdue,
          case when i.responded is not null then
            floor(extract(epoch from i.responded-i.created))::bigint end as response_seconds,
          coalesce(not t.blocked and not t.pending and t.role in ('super','admin','manager','analyst')
             and (t.id=p.owner or a.access='operator'),false) as assignee_available
          from ob_incidents i join ob_projects p on p.id=i.project
          left join users t on t.id=i.assignee
          left join ob_project_access a on a.project=i.project and a.uid=t.id and a.token is null
          where i.project=:pid"""


def card(db, pid, iid):
    result = rows(db, CARD + " and i.id=:iid", pid=pid, iid=iid)
    if not result:
        raise HTTPException(404, "Инцидент не найден")
    return dict(result[0])


def workload(db, pid):
    return dict(
        rows(
            db,
            "with queue as ("
            + CARD
            + """ and i.closed is null)
        select count(*) as active,
               count(*) filter(where status='open') as awaiting_response,
               count(*) filter(where status='working') as working,
               count(*) filter(where overdue) as overdue,
               count(*) filter(where not assignee_available) as needs_assignment,
               count(*) filter(where missed_deadline) as missed_deadlines,
               min(due) filter(where responded is null) as earliest_due,
               array(select id from queue order by overdue desc,assignee_available,
                     responded is null desc,due,id limit 5) as priority_ids
        from queue""",
            pid=pid,
        )[0]
    )


def evidence(db, pid, version, fingerprint, run):
    if fingerprint:
        data = rows(
            db,
            """select created, left(item->>'body',300) as excerpt,item->>'link' as link,
                         item->>'sentiment' as sentiment from ob_mentions
                         where project=:pid and version=:v and fingerprint=:fp""",
            pid=pid,
            v=version,
            fp=fingerprint,
        )
    else:
        data = rows(
            db,
            """select created,result->'signal' as signal,result->'early_warning' as warning
                         from ob_runs where project=:pid and version=:v and id=:run and not trial
                           and (jsonb_array_length(result->'signal'->'kinds')>0
                                or jsonb_array_length(result->'early_warning'->'items')>0)""",
            pid=pid,
            v=version,
            run=run,
        )
    return data[0] if data else None


def available(db, project, uid):
    if uid is None or uid == project["owner"]:
        return True
    return bool(
        sql(
            db,
            """select 1 from ob_project_access a join users u on u.id=a.uid
                  where a.project=:pid and a.uid=:uid and a.access='operator' and a.token is null
                  and not u.blocked and not u.pending and u.role in ('super','admin','manager','analyst')
                  for share of a,u skip locked""",
            pid=project["id"],
            uid=uid,
        ).scalar()
    )


def check_assignee(db, project, uid):
    if not available(db, project, uid):
        raise HTTPException(409, "Назначьте доступного оператора проекта или владельца")


def refresh_notices(db, iid=None):
    """Keep acknowledged rows as deduplication keys until incident cleanup."""
    sql(
        db,
        """insert into ob_incident_notices(incident,revision,uid,kind)
           select t.incident,t.revision,t.uid,t.kind from ob_incident_targets t
           where (cast(:iid as bigint) is null or t.incident=:iid)
             and not exists(select 1 from ob_incident_notices n where n.incident=t.incident
                 and n.revision=t.revision and n.uid=t.uid and n.kind=t.kind)
           order by t.due,t.incident,t.uid limit 200 on conflict do nothing""",
        iid=iid,
    )


def response_stats(db, project, days):
    # Attribute response to the actual actor, not a later assignment.
    metrics = rows(
        db,
        """with cohort as (
             select i.*,h.actor,extract(epoch from i.responded-i.created) as seconds
             from ob_incidents i left join lateral (
                 select actor from ob_incident_history
                 where incident=i.id and action in ('start','dismiss') order by revision limit 1
             ) h on true
             where i.project=:pid and i.created>=statement_timestamp()-make_interval(days=>:days)
           )
           select grouping(actor) as overall,actor,count(*) as total,
                  count(responded) as responded,
                  count(*) filter(where responded<=due) as on_time,
                  count(*) filter(where responded>due) as late,
                  count(*) filter(where responded is null and due<statement_timestamp()) as overdue,
                  count(*) filter(where responded is null and due>=statement_timestamp()) as pending,
                  count(*) filter(where status='resolved') as resolved,
                  count(*) filter(where status='dismissed') as dismissed,
                  percentile_cont(0.5) within group(order by seconds::double precision) as median_seconds,
                  percentile_cont(0.9) within group(order by seconds::double precision) as p90_seconds
           from cohort group by grouping sets ((),(actor))
           having grouping(actor)=1 or actor is not null
           order by overall desc,responded desc,actor limit 51""",
        pid=project["id"],
        days=days,
    )
    overall, *responders = [dict(row) for row in metrics]
    for row in [overall, *responders]:
        row.pop("overall")
        for field in ("median_seconds", "p90_seconds"):
            if row[field] is not None:
                row[field] = round(row[field], 2)
    overall.pop("actor")
    evaluated = overall["responded"] + overall["overdue"]
    overall["on_time_share"] = overall["on_time"] / evaluated if evaluated else None
    retention = project["config"]["retention"]
    result = {
        "days": days,
        "overall": overall,
        "retention_days": retention,
        "retention_limited": days > retention,
    }
    if project["access"] == "owner":
        result["responders"] = responders
    return result


def record(db, pid, iid, actor, action, note=""):
    sql(
        db,
        """insert into ob_incident_history(incident,revision,actor,assignee,action,status,note)
             select id,revision,:actor,assignee,:action,status,:note from ob_incidents
             where project=:pid and id=:iid""",
        pid=pid,
        iid=iid,
        actor=actor,
        action=action,
        note=note.strip(),
    )
    audit(db, actor, "ob.incident." + action, pid)
    refresh_notices(db, iid)
    return card(db, pid, iid)


def insert_incident(db, pid, x, actor, reason=None, rule_revision=None):
    iid = sql(
        db,
        """insert into ob_incidents(project,version,title,fingerprint,run,assignee,remind_minutes,
                                   automatic_reason,rule_revision,created,due)
             values(:pid,:version,:title,:fingerprint,:run,:assignee,:remind_minutes,:reason,:rule_revision,
                    statement_timestamp(),statement_timestamp()+make_interval(mins=>:response_minutes))
             on conflict do nothing returning id""",
        pid=pid,
        reason=reason,
        rule_revision=rule_revision,
        **x.model_dump(),
    ).scalar()
    if not iid:
        raise HTTPException(409, "По этому основанию уже есть открытый инцидент")
    return record(db, pid, iid, actor, "create", "По правилу проекта" if reason else "")


def register(router, User, DB, project, lock_writer, limit):
    def writable(db, u, pid):
        limit(f"ob:incidents:{u['id']}", 30, 60)
        lock_writer(db, u)
        p = project(db, u, pid, True)
        if p["access"] == "reader":
            raise HTTPException(403, "Требуются права оператора")
        if (
            p["access"] != "owner"
            and not sql(
                db,
                """select 1 from users where id=:owner and not blocked and not pending
                   and role in ('super','admin','manager','analyst') for share skip locked""",
                owner=p["owner"],
            ).scalar()
        ):
            raise HTTPException(403, "Управление проектом недоступно")
        return p

    @router.get("/openbrand/incident-notices")
    def inbox(u: User, db: DB):
        limit(f"ob:incident-inbox:{u['id']}", 60, 60)
        return rows(
            db,
            """select n.id,n.kind,n.created,t.project,n.incident,n.revision,i.title,i.due,i.status
               from ob_incident_notices n join ob_incident_targets t using(incident,revision,uid,kind)
               join ob_incidents i on i.id=n.incident
               where n.uid=:uid and n.read_at is null
               order by (n.kind='overdue') desc,i.due,n.id limit 50""",
            uid=u["id"],
        )

    @router.post("/openbrand/incident-notices/{nid}/read")
    def read_notice(nid: Key, u: User, db: DB):
        limit(f"ob:incident-read:{u['id']}", 60, 60)
        sql(
            db,
            """update ob_incident_notices n set read_at=statement_timestamp()
               from ob_incident_targets t where n.id=:nid and n.uid=:uid and n.read_at is null
                 and (n.incident,n.revision,n.uid,n.kind)=(t.incident,t.revision,t.uid,t.kind)""",
            uid=u["id"],
            nid=nid,
        )
        return {"ok": True}

    @router.get(BASE + "/assignees")
    def assignees(pid: int, u: User, db: DB):
        p = project(db, u, pid)
        if p["access"] != "owner":
            raise HTTPException(403, "Ответственного назначает владелец")
        return rows(
            db,
            """select t.id,t.name from users t
               where not t.blocked and not t.pending and t.role in ('super','admin','manager','analyst')
                 and (t.id=:owner or exists (
                     select 1 from ob_project_access a where a.project=:pid and a.uid=t.id
                         and a.access='operator' and a.token is null))
               order by (t.id=:owner) desc,t.name,t.id""",
            owner=p["owner"], pid=pid,
        )

    @router.get(BASE + "/metrics")
    def metrics(pid: int, u: User, db: DB, days: int = Query(7, ge=1, le=90)):
        limit(f"ob:incident-metrics:{u['id']}", 15, 60)
        p = project(db, u, pid)
        return response_stats(db, p, days)

    @router.get(BASE)
    def queue(
        pid: int,
        u: User,
        db: DB,
        state: Literal["active", "open", "working", "resolved", "dismissed", "all"] = "active",
        mine: bool = False,
        overdue: bool = False,
        unassigned: bool = False,
        before: Key | None = None,
        size: int = Query(30, ge=1, le=100),
    ):
        project(db, u, pid)
        result = rows(
            db,
            "with queue as (" + CARD
            + """
            and (:state='all' or (:state='active' and i.closed is null) or i.status=:state)
            and (not :mine or i.assignee=:uid)
            and (not :overdue or (i.responded is null and statement_timestamp()>i.due))
            and i.id<:before)
            select * from queue where not :unassigned or (closed is null and not assignee_available)
            order by id desc limit :cap""",
            unassigned=unassigned,
            pid=pid,
            state=state,
            mine=mine,
            uid=u["id"],
            overdue=overdue,
            before=before or 9223372036854775807,
            cap=size + 1,
        )
        return {
            "items": result[:size],
            "before": result[size - 1]["id"] if len(result) > size else None,
            "workload": workload(db, pid),
        }

    @router.get(BASE + "/{iid}")
    def detail(pid: int, iid: Key, u: User, db: DB):
        project(db, u, pid)
        item = card(db, pid, iid)
        item["evidence"] = evidence(db, pid, item["version"], item["fingerprint"], item["run"])
        item["matches"] = rows(
            db,
            """select m.run,m.reasons,r.created,r.result->'signal'->'examples' as examples,
                      r.result->'early_warning'->'items' as stories
               from ob_incident_matches m join ob_runs r on r.id=m.run
                   where m.incident=:iid and r.project=:pid and r.version=:v order by m.run desc limit 20""",
            iid=iid,
            pid=pid,
            v=item["version"],
        )
        item["history"] = rows(
            db,
            """select revision,actor,action,assignee,status,note,created
                               from ob_incident_history where incident=:iid and revision<=:rev
                               order by revision desc limit 50""",
            iid=iid,
            rev=item["revision"],
        )
        return item

    @router.post(BASE)
    def create(pid: int, x: NewIncident, u: User, db: DB):
        p = writable(db, u, pid)
        if x.version != p["version"]:
            raise HTTPException(409, "Версия стратегии изменилась")
        if p["access"] != "owner" and x.assignee not in (None, u["id"]):
            raise HTTPException(403, "Других участников назначает владелец")
        check_assignee(db, p, x.assignee)
        if not evidence(db, pid, x.version, x.fingerprint, x.run):
            raise HTTPException(404, "Публикация или сигнал не найдены в этой версии")
        if (
            x.run
            and sql(
                db,
                """select 1 from ob_incident_matches m join ob_incidents i on i.id=m.incident
                             where m.run=:run and i.project=:pid and i.closed is null""",
                pid=pid,
                run=x.run,
            ).scalar()
        ):
            raise HTTPException(409, "Сигнал уже связан с открытым инцидентом")
        return insert_incident(db, pid, x, u["id"])

    @router.post(BASE + "/{iid}")
    def change(pid: int, iid: Key, x: Decision, u: User, db: DB):
        p = writable(db, u, pid)
        item = card(db, pid, iid)
        if item["revision"] != x.revision or item["closed"]:
            raise HTTPException(409, "Карточка изменилась или закрыта")
        owner = p["access"] == "owner"
        assigned, status = item["assignee"], item["status"]
        if x.action == "assign":
            if not owner:
                raise HTTPException(403, "Ответственного назначает владелец")
            check_assignee(db, p, x.assignee)
            if assigned == x.assignee:
                raise HTTPException(409, "Ответственный уже назначен")
            assigned = x.assignee
        elif x.action == "start":
            if status != "open":
                raise HTTPException(409, "Инцидент уже в работе")
            if item["assignee_available"] and assigned != u["id"]:
                raise HTTPException(403, "Инцидент назначен другому участнику")
            assigned, status = u["id"], "working"
        else:
            if not owner and assigned != u["id"]:
                raise HTTPException(403, "Закрыть может ответственный или владелец")
            if x.action == "resolve" and status != "working":
                raise HTTPException(409, "Сначала возьмите инцидент в работу")
            status = "resolved" if x.action == "resolve" else "dismissed"
        sql(
            db,
            """update ob_incidents set revision=revision+1,assignee=:uid,status=:status,
                responded=case when :status<>'open' then coalesce(responded,statement_timestamp()) end,
                closed=case when :status in ('resolved','dismissed') then statement_timestamp() end
                where project=:pid and id=:iid""",
            pid=pid,
            iid=iid,
            uid=assigned,
            status=status,
        )
        return record(db, pid, iid, u["id"], x.action, x.note)
