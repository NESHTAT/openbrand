"""Persist scheduled rotation independently of retained runs and imports."""

from alembic import op

revision = "038"
down_revision = "037"


def upgrade():
    op.execute("""create table ob_rotation (
        project int primary key, version int not null,
        next_source int not null check (next_source >= 0),
        positions jsonb not null,
        foreign key(project,version) references ob_strategies on delete cascade
    )""")


def downgrade():
    op.drop_table("ob_rotation")
