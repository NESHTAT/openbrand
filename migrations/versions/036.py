"""Explicit project grants, independent of personal workspace ownership."""

from alembic import op

revision = "036"
down_revision = "035"


def upgrade():
    op.execute("""create table ob_project_access (
        project integer references ob_projects on delete cascade,
        uid integer references users on delete cascade,
        access text not null check(access in ('reader','operator')),
        token text unique, expires timestamptz,
        primary key(project,uid),
        check ((token is null) = (expires is null))
    )""")
    op.execute("create index ob_access_uid on ob_project_access(uid,project)")


def downgrade():
    op.drop_table("ob_project_access")
