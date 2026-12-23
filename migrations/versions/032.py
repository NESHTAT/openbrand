"""Pending in-app notifications. Historical runs are not replayed."""
from alembic import op

revision = "032"
down_revision = "031"


def upgrade():
    op.execute("""create table ob_notifications (
        run bigint primary key references ob_runs(id) on delete cascade,
        fingerprint text not null
    )""")


def downgrade():
    op.drop_table("ob_notifications")
