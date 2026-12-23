"""Pending standalone account invitations; no user is created until acceptance."""

from alembic import op

revision = "033"
down_revision = "032"


def upgrade():
    op.execute("""create table ob_invites (
        id serial primary key,
        issuer integer not null references users(id) on delete cascade,
        email text not null unique,
        proof text not null,
        delivery text not null check (delivery in ('manual','email')),
        created timestamptz not null default now(),
        expires timestamptz not null default now()+interval '24 hours'
    )""")
    op.execute("create index ob_invites_expiry on ob_invites(expires)")


def downgrade():
    op.drop_table("ob_invites")
