"""Opt-in incident rules per strategy, with links to repeated signals."""

from alembic import op

revision = "042"
down_revision = "041"


def upgrade():
    op.execute("""create table ob_incident_rules (
        project int not null, version int not null, revision int not null,
        settings jsonb not null, primary key(project,version),
        foreign key(project,version) references ob_strategies on delete cascade
    )""")
    op.execute("""alter table ob_incidents add column automatic_reason text,
                  add column rule_revision int""")
    op.execute("""create index ob_incident_auto on ob_incidents
                  (project,version,rule_revision,automatic_reason,created desc)
                  where closed is null and automatic_reason is not null""")
    op.execute("""create table ob_incident_matches (
         run bigint primary key references ob_runs on delete cascade,
         incident bigint not null references ob_incidents on delete cascade,
         reasons jsonb not null
    )""")
    op.execute("create index ob_matches_incident on ob_incident_matches(incident,run desc)")


def downgrade():
    op.drop_table("ob_incident_matches")
    op.drop_index("ob_incident_auto", table_name="ob_incidents")
    op.execute("alter table ob_incidents drop column automatic_reason, drop column rule_revision")
    op.drop_table("ob_incident_rules")
