"""Project-wide calendar report schedule, in minutes after midnight UTC."""

from alembic import op

revision = "045"
down_revision = "044"


def upgrade():
    op.execute("""create table ob_digest_schedule (
        project integer primary key references ob_projects(id) on delete cascade,
        revision integer not null check(revision>0),
        day_minute integer check(day_minute between 0 and 1439),
        week_minute integer check(week_minute between 0 and 1439)
    )""")


def downgrade():
    op.drop_table("ob_digest_schedule")
