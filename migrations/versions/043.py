"""Versioned relevance decisions attached to retained publications."""

from alembic import op

revision = "043"
down_revision = "042"


def upgrade():
    op.execute("""create table ob_relevance (
        project int not null, fingerprint text not null,
        label text check(label in ('relevant','irrelevant')),
        revision int not null, updated timestamptz not null default statement_timestamp(),
        primary key(project,fingerprint),
        foreign key(project,fingerprint) references ob_mentions on delete cascade
    )""")


def downgrade():
    op.drop_table("ob_relevance")
