"""First observation of an exact text in another configured feed."""

from alembic import op

revision = "037"
down_revision = "036"


def upgrade():
    op.execute("""create table ob_copies (
        project int not null, fingerprint text not null,
        slot smallint not null check (slot between 0 and 9),
        created timestamptz not null default now(), link text not null, published text,
        primary key(project,fingerprint,slot),
        foreign key(project,fingerprint) references ob_mentions on delete cascade
    )""")


def downgrade():
    op.drop_table("ob_copies")
