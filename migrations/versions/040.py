"""Project incident queue and immutable response history."""

from alembic import op

revision = "040"
down_revision = "039"


def upgrade():
    op.execute("""create table ob_incidents (
        id bigserial primary key, project integer not null, version integer not null,
        title text not null, fingerprint text, run bigint,
        assignee integer references users on delete set null,
        status text not null default 'open' check(status in ('open','working','resolved','dismissed')),
        revision integer not null default 1,
        created timestamptz not null, due timestamptz not null,
        responded timestamptz, closed timestamptz,
        check ((fingerprint is null) <> (run is null)),
        check ((status='open') = (responded is null)),
        check ((status in ('resolved','dismissed')) = (closed is not null)),
        foreign key(project,version) references ob_strategies on delete cascade
    )""")
    op.execute("create index ob_incidents_queue on ob_incidents(project,status,due,id)")
    for column in ("fingerprint", "run"):
        op.execute(f"""create unique index ob_incidents_{column} on ob_incidents(project,version,{column})
                       where closed is null""")
    op.execute("""create table ob_incident_history (
        incident bigint references ob_incidents on delete cascade, revision integer not null,
        actor integer references users on delete set null, assignee integer references users on delete set null,
        action text not null, status text not null, note text not null,
        created timestamptz not null default clock_timestamp(), primary key(incident,revision)
    )""")


def downgrade():
    op.drop_table("ob_incident_history")
    op.drop_table("ob_incidents")
