"""Installation-level access controls, restricted to standalone OpenBrand accounts."""

import os
from typing import Literal, get_args

from fastapi import HTTPException, Query

from openbrand_core.search.strategy import Strict

from .core import audit, rows, sql
from .registration import require_operator

AccessAction = Literal["block", "unblock", "read_only", "allow_edit", "revoke_sessions"]
ACCESS = ["ob.access." + action for action in get_args(AccessAction)]
INVITES = ["ob.invite.issue", "ob.invite.revoke", "ob.invite.accept"]
PERSONAL = [
    "login",
    "logout",
    "revoke",
    "sessions.revoke_others",
    "password.change",
    "password.first_login",
    "ob.account.register",
    "ob.account.reset",
    "ob.account.verify",
    "ob.account.email_requested",
    "ob.account.email_changed",
    "ob.recovery.issue",
    "ob.recovery.revoke",
    "ob.recovery.reset",
    "ob.invite.accept",
]


class AccessChange(Strict):
    action: AccessAction


def event_page(events):
    return {"items": events[:50], "next": events[49]["id"] if len(events) > 50 else None}


def register_admin(router, User, DB, limit, challenge_key):
    path = "/openbrand/admin/accounts"

    @router.get("/openbrand/account/security-events")
    def security_events(u: User, db: DB, before: int | None = Query(None, gt=0, le=2**63 - 1)):
        if os.getenv("OB_ONLY") != "1":
            raise HTTPException(404)
        limit(f"ob:security:{u['id']}", 60, 60)
        # Failed logins have no authenticated actor; object_id is the target.
        return event_page(
            rows(
                db,
                """select id,created,action from (
                 (select id,created,action from audit_logs
                  where uid=:uid and action=any(:personal) and id<:before
                  order by id desc limit 51)
                 union all
                 (select id,created,action from audit_logs
                  where object_id=:uid and action=any(:targeted) and id<:before
                  order by id desc limit 51)
               ) events order by id desc limit 51""",
                uid=u["id"],
                personal=PERSONAL,
                targeted=ACCESS + ["ob.login.failed"],
                before=before or 2**63 - 1,
            )
        )

    @router.get("/openbrand/admin/events")
    def admin_events(
        u: User,
        db: DB,
        before: int | None = Query(None, gt=0, le=2**63 - 1),
        account_id: int | None = Query(None, gt=0, le=2147483647),
    ):
        require_operator(u)
        limit(f"ob:admin-events:{u['id']}", 60, 60)
        return event_page(
            rows(
                db,
                """select id,created,action,uid as actor_id,
                      case when action=any(:access) then object_id end as account_id,
                      case when action=any(:invites) then object_id end as invitation_id
               from audit_logs where id<:before and action=any(:actions)
                 and (cast(:target as int) is null or object_id=:target)
               order by id desc limit 51""",
                before=before or 2**63 - 1,
                target=account_id,
                access=ACCESS,
                invites=INVITES,
                actions=ACCESS if account_id else ACCESS + INVITES,
            )
        )

    @router.get(path)
    def accounts(
        u: User,
        db: DB,
        before: int | None = Query(None, gt=0, le=2147483647),
        q: str = Query("", max_length=180),
        blocked: bool | None = None,
    ):
        require_operator(u)
        limit(f"ob:accounts:{u['id']}", 60, 60)
        page = rows(
            db,
            """select a.id,a.email,a.name,a.role,a.blocked,
                      a.email_verified_at is not null as verified,
                      (select count(*) from user_sessions s
                       where s.uid=a.id and s.expires>now()) as sessions
                 from users a join ob_members m on m.uid=a.id
                where a.role in ('analyst','viewer') and not a.pending and a.id<:before
                  and (cast(:blocked as boolean) is null or a.blocked=:blocked)
                  and strpos(lower(a.email||' '||a.name),lower(:q))>0
                order by a.id desc limit 51""",
            before=before or 2147483648,
            blocked=blocked,
            q=q.strip(),
        )
        return {"items": page[:50], "next": page[49]["id"] if len(page) > 50 else None}

    @router.post(path + "/{uid}")
    def change(uid: int, x: AccessChange, u: User, db: DB):
        require_operator(u)
        limit(f"ob:access:{u['id']}", 30, 60)
        if uid == u["id"]:
            raise HTTPException(403, "Нельзя изменить собственный доступ")
        target = (
            sql(
                db,
                """select a.id,a.email,a.password,a.role,a.blocked
                         from users a join ob_members m on m.uid=a.id
                         where a.id=:uid and a.role in ('analyst','viewer') and not a.pending
                         for update of a""",
                uid=uid,
            )
            .mappings()
            .first()
        )
        if not target:
            raise HTTPException(404, "Аккаунт не найден")
        role = {"read_only": "viewer", "allow_edit": "analyst"}.get(x.action, target["role"])
        blocked = {"block": True, "unblock": False}.get(x.action, target["blocked"])
        changed = (role, blocked) != (target["role"], target["blocked"])
        paused = revoked = 0
        if changed:
            sql(
                db,
                "update users set blocked=:blocked,role=:role where id=:uid",
                uid=uid,
                blocked=blocked,
                role=role,
            )
            if blocked or role == "viewer":
                paused = sql(
                    db, "update ob_projects set active=false where owner=:uid and active", uid=uid
                ).rowcount
            if x.action == "block":
                keys = [
                    challenge_key(action, target["email"], target)
                    for action in ("recovery", "reset", "verify", "email")
                ]
                sql(db, "delete from ob_codes where challenge=any(:keys)", keys=keys)
        if changed or x.action == "revoke_sessions":
            revoked = sql(db, "delete from user_sessions where uid=:uid", uid=uid).rowcount
            audit(db, u["id"], "ob.access." + x.action, uid)
        return {"id": uid, "role": role, "blocked": blocked, "paused": paused, "revoked": revoked}
