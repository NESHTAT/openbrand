"""Short-lived, purpose-bound challenges for email registration and recovery."""

from alembic import op

revision = "031"
down_revision = "030"


def upgrade():
    op.execute("""create table ob_codes(
        challenge text primary key, proof text not null, expires timestamptz not null,
        remaining smallint not null check(remaining between 0 and 5)
    )""")
    op.execute("create index ob_codes_expiry on ob_codes(expires)")


def downgrade():
    raise RuntimeError("Retain the additive table when rolling back the application")
