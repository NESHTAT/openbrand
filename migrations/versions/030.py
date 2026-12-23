"""Add independent workspaces. Never infer ownership from legacy regions."""

from alembic import op

revision = "030"
down_revision = "029"

DDL = """
create table ob_members (
 uid integer primary key references users(id) on delete cascade,
 org uuid not null default gen_random_uuid(),
 unique(org,uid)
);
create table ob_projects (
 id serial primary key, org uuid not null, owner integer not null,
 foreign key(org,owner) references ob_members(org,uid) on delete cascade,
 version integer not null default 1, active boolean not null default false,
 due timestamptz not null default now(), failures integer not null default 0,
 created timestamptz not null default now()
);
create index ob_due on ob_projects(due) where active;
create table ob_strategies (
 project integer references ob_projects on delete cascade, version integer,
 config jsonb not null, created timestamptz not null default now(),
 primary key(project,version)
);
create table ob_runs (
 id bigserial primary key, project integer not null, version integer not null,
 trial boolean not null, result jsonb not null, created timestamptz not null default now(),
 foreign key(project,version) references ob_strategies on delete cascade
);
create index ob_history on ob_runs(project,version,id desc);
create table ob_mentions (
 project integer references ob_projects on delete cascade, fingerprint text,
 version integer not null, item jsonb not null, created timestamptz not null default now(),
 primary key(project,fingerprint),
 foreign key(project,version) references ob_strategies on delete cascade
);
create index ob_feed on ob_mentions(project,created desc);
create table ob_seen (
 project integer, version integer, fingerprint text, created timestamptz not null default now(),
 primary key(project,version,fingerprint),
 foreign key(project,version) references ob_strategies on delete cascade
);
"""


def upgrade():
    op.execute(DDL)


def downgrade():
    raise RuntimeError("Keep the additive tables or restore a backup into a new volume")
