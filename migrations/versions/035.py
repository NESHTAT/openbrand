"""Calendar digests for a single project strategy."""

from alembic import op

revision = "035"
down_revision = "034"


def upgrade():
    op.execute("""create table ob_digests (
        project integer not null, version integer not null,
        period text not null check(period in ('day','week')),
        period_end timestamptz not null, summary jsonb not null,
        primary key(project,version,period,period_end),
        foreign key(project,version) references ob_strategies on delete cascade
    )""")


def downgrade():
    op.drop_table("ob_digests")
