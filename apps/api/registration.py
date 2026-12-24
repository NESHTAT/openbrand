"""Account provisioning and invitation-only registration for standalone OpenBrand."""

import os
from typing import Literal

from fastapi import HTTPException, Query, Request, Response
from pydantic import EmailStr, Field

from openbrand_core.search.strategy import Strict

from . import mail
from .core import audit, digest, hasher, rows, secret, sql


class Invitation(Strict):
    email: EmailStr
    delivery: Literal["manual", "email"] = "manual"


class Acceptance(Strict):
    email: EmailStr
    code: str = Field(pattern=r"^[A-Za-z0-9_-]{43}$", repr=False)
    password: str = Field(min_length=14, max_length=128, repr=False)


def mode():
    return os.getenv("REGISTRATION_MODE", "local" if os.getenv("OB_NATIVE") == "1" else "invite")


def create_analyst(db, email, password_hash, verified):
    uid = sql(
        db,
        """insert into users(email,name,role,region,department,password,email_verified_at)
           values(:email,:name,'analyst','','',:password,case when :verified then now() end)
           on conflict(email) do nothing returning id""",
        email=email,
        name=email.split("@")[0],
        password=password_hash,
        verified=verified,
    ).scalar()
    if not uid:
        raise HTTPException(409, "Аккаунт уже существует. Войдите с паролем.")
    sql(db, "insert into ob_members(uid) values(:uid)", uid=uid)
    return uid


def require_invites():
    if os.getenv("OB_ONLY") != "1" or mode() != "invite":
        raise HTTPException(403, "Регистрация по приглашениям отключена")


def require_operator(u):
    if os.getenv("OB_ONLY") != "1" or u["role"] != "super":
        raise HTTPException(403, "Требуются права администратора установки")


def register_invites(router, User, DB, limit, open_session):
    path = "/openbrand/account/invitations"

    @router.get(path)
    def pending(u: User, db: DB, before: int | None = Query(None, gt=0, le=2147483647)):
        require_operator(u)
        items = rows(
            db,
            """select id,email,delivery,created,expires from ob_invites
                          where issuer=:uid and expires>now() and id<:before
                          order by id desc limit 51""",
            uid=u["id"],
            before=before or 2147483648,
        )
        return {"items": items[:50], "next": items[49]["id"] if len(items) > 50 else None}

    @router.post(path)
    def issue(x: Invitation, u: User, db: DB):
        require_operator(u)
        require_invites()
        limit(f"ob:invite:{u['id']}", 30, 600)
        email = x.email.lower()
        if x.delivery == "email":
            if not mail.enabled() or not os.getenv("SMTP_FROM"):
                raise HTTPException(503, "Почта не настроена")
            limit("ob:send:" + digest(email), 3, 600)
        code = secret()
        sql(db, "delete from ob_invites where expires<=now()")
        invitation = (
            sql(
                db,
                """insert into ob_invites(issuer,email,proof,delivery)
            values(:uid,:email,:proof,:delivery)
            on conflict(email) do update set id=excluded.id, proof=excluded.proof,
                delivery=excluded.delivery, created=excluded.created, expires=excluded.expires
            where ob_invites.issuer=excluded.issuer returning id,expires""",
                uid=u["id"],
                email=email,
                proof=digest(code),
                delivery=x.delivery,
            )
            .mappings()
            .first()
        )
        if not invitation:
            raise HTTPException(409, "Приглашение уже выдано")
        # A concurrent acceptance may have committed while the upsert waited.
        if sql(db, "select 1 from users where email=:email", email=email).scalar():
            raise HTTPException(409, "Аккаунт уже существует")
        result = {**invitation, "delivery": x.delivery}
        if x.delivery == "email":
            try:
                mail.send_message(
                    email,
                    "Приглашение в OpenBrand",
                    f"Ваш одноразовый код приглашения:\n{code}\nСрок действия — 24 часа.",
                )
            except (OSError, KeyError, ValueError):
                raise HTTPException(503, "Не удалось отправить приглашение") from None
        else:
            result["code"] = code
        audit(db, u["id"], "ob.invite.issue", invitation["id"])
        return result

    @router.post(path + "/{invite_id}/revoke")
    def revoke(invite_id: int, u: User, db: DB):
        require_operator(u)
        if not sql(
            db, "delete from ob_invites where id=:iid and issuer=:uid", iid=invite_id, uid=u["id"]
        ).rowcount:
            raise HTTPException(404, "Приглашение не найдено")
        audit(db, u["id"], "ob.invite.revoke", invite_id)
        return {"ok": True}

    @router.post(path + "/accept")
    def accept(x: Acceptance, req: Request, resp: Response, db: DB):
        require_invites()
        email = x.email.lower()
        limit("ob:invite:ip:" + req.client.host, 30, 600)
        limit("ob:invite:email:" + digest(email), 10, 600)
        if not x.password.strip():
            raise HTTPException(422, "Введите пароль")
        invitation = (
            sql(
                db,
                """delete from ob_invites i using users u
            where i.email=:email and i.proof=:proof and i.expires>clock_timestamp()
            and i.issuer=u.id and u.role='super' and not u.blocked and not u.pending
            returning i.id,i.delivery""",
                email=email,
                proof=digest(x.code),
            )
            .mappings()
            .first()
        )
        if not invitation:
            raise HTTPException(400, "Приглашение недействительно или истекло")
        uid = create_analyst(db, email, hasher.hash(x.password), invitation["delivery"] == "email")
        audit(db, uid, "ob.invite.accept", invitation["id"])
        return open_session({"id": uid}, req, resp, db)
