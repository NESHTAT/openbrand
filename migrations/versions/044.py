"""Mark approved optimizations and anchor follow-up to the first scheduled run."""

from alembic import op

revision = "044"
down_revision = "043"


def upgrade():
    op.execute("""create table ob_optimizations (
        project int not null, version int not null check(version>1),
        started timestamptz, primary key(project,version),
        foreign key(project,version) references ob_strategies on delete cascade
    )""")


def downgrade():
    op.drop_table("ob_optimizations")
