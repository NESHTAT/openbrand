"""Account-bound invitations. Personal workspaces never change owners."""

from typing import Literal

from fastapi import HTTPException
from pydantic import Field

from openbrand_core.search.strategy import Strict

from .core import audit, digest, rows, secret, sql


class Grant(Strict):
    uid: int = Field(gt=0, le=2147483647)
    access: Literal["reader", "operator", "revoke"]


class Acceptance(Strict):
    code: str = Field(pattern=r"^[A-Za-z0-9_-]{43}$")


def register(router, User, DB, owned, lock_writer, limit):
    @router.get("/openbrand/team")
    def team(u: User, db: DB):
        return rows(
            db,
            """select a.project,a.uid,a.access,a.expires,
                   case when a.token is null then t.name end as name
            from ob_project_access a join ob_projects p on p.id=a.project
            join users t on t.id=a.uid
            where p.owner=:uid and (a.expires is null or a.expires>now())
            order by a.uid,a.project""",
            uid=u["id"],
        )

    @router.post("/openbrand/projects/{pid}/access")
    def grant(pid: int, x: Grant, u: User, db: DB):
        limit(f"ob:grant:{u['id']}", 30, 60)
        lock_writer(db, u)
        owned(db, u, pid, True)
        if x.uid == u["id"]:
            raise HTTPException(422, "Владелец уже имеет полный доступ")
        args = {"pid": pid, "uid": x.uid}
        if x.access == "revoke":
            sql(db, "delete from ob_project_access where project=:pid and uid=:uid", **args)
            audit(db, u["id"], f"ob.team.revoke.{x.uid}", pid)
            return {"ok": True}
        if not sql(
            db, "select 1 from users where id=:uid and not blocked and not pending", uid=x.uid
        ).scalar():
            raise HTTPException(404, "Аккаунт недоступен")
        code = secret()
        expires = sql(
            db,
            """insert into ob_project_access as a(project,uid,access,token,expires)
            values(:pid,:uid,:access,:token,clock_timestamp()+interval '24 hours')
            on conflict(project,uid) do update set access=excluded.access,
              token=case when a.token is not null then excluded.token end,
              expires=case when a.token is not null then excluded.expires end
            returning expires""",
            **args,
            access=x.access,
            token=digest(code),
        ).scalar_one()
        audit(db, u["id"], f"ob.team.{x.access}.{x.uid}", pid)
        return {"code": code if expires else None, "expires": expires}

    @router.post("/openbrand/team/accept")
    def accept(x: Acceptance, u: User, db: DB):
        limit(f"ob:join:{u['id']}", 10, 60)
        pid = sql(
            db,
            """update ob_project_access a set token=null,expires=null
            from ob_projects p join users t on t.id=p.owner
            where a.project=p.id and not t.blocked and not t.pending
              and a.uid=:uid and a.token=:token and a.expires>clock_timestamp()
            returning a.project""",
            uid=u["id"],
            token=digest(x.code),
        ).scalar()
        if not pid:
            raise HTTPException(404, "Приглашение недействительно")
        audit(db, u["id"], "ob.team.accept", pid)
        return {"project": pid}

    @router.post("/openbrand/team/{uid}/revoke")
    def revoke(uid: int, u: User, db: DB):
        lock_writer(db, u)
        removed = sql(
            db,
            """delete from ob_project_access a using ob_projects p
            where a.project=p.id and p.owner=:owner and a.uid=:uid""",
            owner=u["id"],
            uid=uid,
        ).rowcount
        audit(db, u["id"], "ob.team.revoke_all", uid)
        return {"removed": removed}
