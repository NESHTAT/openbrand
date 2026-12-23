"""Durable incident inbox. Recipient eligibility is checked again on every read."""

from alembic import op

revision = "041"
down_revision = "040"


def upgrade():
    op.execute("""alter table ob_incidents add column remind_minutes integer not null default 15
                  check(remind_minutes between 0 and 1440)""")
    op.execute("""create table ob_incident_notices (
        id bigserial primary key, incident bigint not null references ob_incidents on delete cascade,
        revision integer not null, uid integer not null references users on delete cascade,
        kind text not null check(kind in ('assigned','unassigned','due_soon','overdue')),
        created timestamptz not null default statement_timestamp(), read_at timestamptz,
        unique(incident,revision,uid,kind)
    )""")
    op.execute("create index ob_incident_inbox on ob_incident_notices(uid,id) where read_at is null")
    op.execute("create index ob_incident_cohort on ob_incidents(project,created)")
    op.execute("""create view ob_incident_targets as
        with eligible as (
            select i.id as incident, i.revision, i.project, i.due, p.owner,
                   case when not t.blocked and not t.pending
                          and t.role in ('super','admin','manager','analyst')
                          and (t.id=p.owner or a.access='operator') then t.id end as assignee,
                   i.responded is null and i.due<statement_timestamp() as late,
                   i.responded is null and i.remind_minutes>0 and
                     statement_timestamp()>=i.due-least(make_interval(mins=>i.remind_minutes),
                                                       (i.due-i.created)/2) as soon,
                   h.action
            from ob_incidents i join ob_projects p on p.id=i.project
            join ob_members m on m.org=p.org and m.uid=p.owner
            join users o on o.id=p.owner
            join ob_incident_history h on h.incident=i.id and h.revision=i.revision
            left join users t on t.id=i.assignee
            left join ob_project_access a on a.project=i.project and a.uid=t.id and a.token is null
            where i.closed is null and not o.blocked and not o.pending
              and o.role in ('super','admin','manager','analyst')
        )
        select incident,revision,project,due,r.uid,
               case when late then 'overdue' when soon then 'due_soon'
                    when assignee is null then 'unassigned' else 'assigned' end as kind
        from eligible cross join lateral (
            select coalesce(assignee,owner) as uid
            union all select owner where late and assignee<>owner
        ) r
        where late or soon or assignee is null or action in ('create','assign')""")


def downgrade():
    op.execute("drop view ob_incident_targets")
    op.drop_index("ob_incident_cohort", table_name="ob_incidents")
    op.drop_table("ob_incident_notices")
    op.drop_column("ob_incidents", "remind_minutes")
