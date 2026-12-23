"""Server-generated registry evidence, separate from editable project facts."""

from alembic import op

revision = "039"
down_revision = "038"


def upgrade():
    op.execute("""create table ob_identity_checks (
        project int primary key, version int not null, checked timestamptz not null,
        evidence jsonb not null,
        foreign key(project,version) references ob_strategies on delete cascade
    )""")


def downgrade():
    op.drop_table("ob_identity_checks")
