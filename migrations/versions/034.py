"""Independent retry windows for sources in an immutable strategy version."""

from alembic import op

revision = "034"
down_revision = "033"


def upgrade():
    op.execute("""create table ob_source_retries (
        project integer not null references ob_projects(id) on delete cascade,
        version integer not null, slot smallint not null,
        failures smallint not null check(failures between 1 and 7),
        retry_at timestamptz not null, restricted boolean not null,
        primary key(project,version,slot)
    )""")


def downgrade():
    op.drop_table("ob_source_retries")
