"""OpenBrand local accounts, optional email verification and password recovery."""

import hmac
import os
import secrets
from typing import Annotated, Literal

from argon2.exceptions import VerificationError
from fastapi import HTTPException, Request, Response
from fastapi.responses import JSONResponse
from pydantic import EmailStr, Field, StringConstraints, field_validator
from sqlalchemy.exc import IntegrityError

from openbrand_core.search.strategy import Strict

from . import mail, security_mail
from .account_admin import register_admin
from .core import audit, digest, hasher, secret, sql
from .registration import create_analyst, register_invites
from .registration import mode as registration_mode


class Challenge(Strict):
    email: EmailStr
    action: Literal["register", "reset"]


class Credentials(Challenge):
    password: str = Field(min_length=14, max_length=128)
    code: str = Field(default="", pattern=r"^([0-9]{8})?$")

    @field_validator("password")
    @classmethod
    def nonblank(cls, value):
        if not value.strip():
            raise ValueError("Введите пароль")
        return value


class Confirmation(Strict):
    code: str = Field(pattern=r"^[0-9]{8}$")


class Profile(Strict):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=150)]


class EmailChange(Strict):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128, repr=False)


class EmailConfirmation(Confirmation):
    email: EmailStr


class RecoveryOwner(Strict):
    password: str = Field(min_length=1, max_length=128, repr=False)


class RecoveryReset(Strict):
    email: EmailStr
    code: str = Field(pattern=r"^[A-Za-z0-9_-]{43}$", repr=False)
    new_password: str = Field(min_length=14, max_length=128, repr=False)


def options():
    native = os.getenv("OB_NATIVE") == "1"
    mode = registration_mode()
    standalone = os.getenv("OB_ONLY") == "1"
    codes = bool(
        standalone
        and mail.enabled()
        and os.getenv("SMTP_FROM")
        and len(os.getenv("SMTP_CODE_SECRET", "")) >= 32
    )
    local = standalone and native and mode == "local" and not mail.enabled()
    return {
        "registration": local or (codes and mode in ("local", "email")),
        "email_codes": codes,
        "recovery_code": standalone and native,
        "edit_name": standalone and native,
        "invitations": standalone and mode == "invite",
    }


def challenge_key(action, email, user=None):
    # Bind recovery and verification to the exact account and credential revision.
    # A password change invalidates outstanding codes without keeping plaintext.
    if user is None:
        return digest(f"{action}:{email}")
    return digest(f"{action}:{user['id']}:{email}:{user['password']}")


def account(db, email, *, lock=False):
    return (
        sql(
            db,
            """select id,password,email_verified_at,blocked,pending,temporary_until from users where email=:email"""
            + (" for update" if lock else ""),
            email=email,
        )
        .mappings()
        .first()
    )


def deliver(db, email, challenge, subject, *, binding=""):
    pin = f"{secrets.randbelow(100_000_000):08}"
    sql(db, "delete from ob_codes where expires<=now()")
    sql(
        db,
        """insert into ob_codes values(:challenge,:proof,now()+interval '10 minutes',5)
           on conflict(challenge) do update set proof=excluded.proof,
           expires=excluded.expires,remaining=5""",
        challenge=challenge,
        proof=mail.code_hash(challenge + binding, pin),
    )
    try:
        mail.send_message(email, f"OpenBrand · {subject}", f"Код OpenBrand: {pin}\nДействует 10 минут.")
    except (OSError, KeyError, ValueError):
        raise HTTPException(503, "Не удалось отправить код") from None


def consume(db, key, code, *, binding=""):
    proof = sql(
        db,
        """update ob_codes set remaining=remaining-1
           where challenge=:key and remaining>0 and expires>clock_timestamp() returning proof""",
        key=key,
    ).scalar()
    if not proof or not hmac.compare_digest(proof, mail.code_hash(key + binding, code)):
        return False
    sql(db, "delete from ob_codes where challenge=:key", key=key)
    return True


def invalid_code():
    # A normal response commits the failed attempt instead of rolling it back.
    return JSONResponse({"detail": "Код неверный или истёк"}, status_code=400)


def require_native():
    if os.getenv("OB_ONLY") != "1" or os.getenv("OB_NATIVE") != "1":
        raise HTTPException(404, "Маршрут отключён")


def recoverable(user):
    return bool(
        user
        and user["password"]
        and not user["blocked"]
        and not user["pending"]
        and user["temporary_until"] is None
    )


def register(router, User, DB, limit, open_session):
    router.get("/openbrand/account/options")(options)
    register_invites(router, User, DB, limit, open_session)
    register_admin(router, User, DB, limit, challenge_key)

    @router.post("/openbrand/account/profile")
    def profile(x: Profile, u: User, db: DB):
        require_native()
        limit(f"ob:profile:{u['id']}", 10, 60)
        sql(db, "update users set name=:name where id=:uid", name=x.name, uid=u["id"])
        audit(db, u["id"], "ob.account.profile")
        return {"name": x.name}

    @router.get("/openbrand/account/security")
    def security(u: User, db: DB):
        require_native()
        limit(f"ob:security-summary:{u['id']}", 60, 60)
        user = account(db, u["email"])
        if not user or user["id"] != u["id"] or user["blocked"] or user["pending"]:
            raise HTTPException(401, "Требуется вход")
        key = challenge_key("recovery", u["email"], user)
        sessions, expires, failures = sql(
            db,
            """select count(*),
                      (select expires from ob_codes where challenge=:key
                       and remaining=1 and expires>now()),
                      (select count(*) from audit_logs where object_id=:uid
                       and action='ob.login.failed' and created>now()-interval '24 hours')
               from user_sessions where uid=:uid and expires>now()
               having bool_or(csrf=:csrf)""",
            uid=u["id"],
            key=key,
            csrf=u["csrf"],
        ).first() or (0, None, 0)
        if not sessions:
            raise HTTPException(401, "Сеанс завершён")
        verified = user["email_verified_at"] is not None
        return {
            "active_sessions": sessions,
            "failed_logins_24h": failures,
            "email_verified": verified,
            "email_recovery": verified and options()["email_codes"],
            "recovery_code_expires": expires if recoverable(user) else None,
        }

    def checked_owner(db, u, password, purpose):
        require_native()
        limit(f"ob:{purpose}:owner:{u['id']}", 6, 600)
        user = account(db, u["email"], lock=True)
        if not recoverable(user) or user["id"] != u["id"]:
            raise HTTPException(401, "Требуется вход")
        try:
            hasher.verify(user["password"], password)
        except VerificationError:
            raise HTTPException(400, "Проверьте текущий пароль") from None
        return user

    @router.post("/openbrand/account/recovery/issue")
    def issue_recovery(x: RecoveryOwner, u: User, db: DB):
        user = checked_owner(db, u, x.password, "recovery")
        key = challenge_key("recovery", u["email"], user)
        code = secret()
        expires = sql(
            db,
            """insert into ob_codes(challenge,proof,expires,remaining)
                         values(:key,:proof,now()+interval '180 days',1)
                         on conflict(challenge) do update set proof=excluded.proof,
                         expires=excluded.expires, remaining=1 returning expires""",
            key=key,
            proof=digest(code),
        ).scalar_one()
        audit(db, u["id"], "ob.recovery.issue")
        return {"code": code, "expires": expires}

    @router.post("/openbrand/account/recovery/revoke")
    def revoke_recovery(x: RecoveryOwner, u: User, db: DB):
        user = checked_owner(db, u, x.password, "recovery")
        key = challenge_key("recovery", u["email"], user)
        sql(db, "delete from ob_codes where challenge=:key", key=key)
        audit(db, u["id"], "ob.recovery.revoke")
        return {"ok": True}

    @router.post("/openbrand/account/recovery/reset")
    def reset_from_recovery(x: RecoveryReset, req: Request, db: DB):
        require_native()
        email = x.email.lower()
        limit("ob:recovery:ip:" + req.client.host, 30, 600)
        limit("ob:recovery:email:" + digest(email), 6, 600)
        if not x.new_password.strip():
            raise HTTPException(422, "Введите новый пароль")
        user = account(db, email, lock=True)
        if not recoverable(user):
            return invalid_code()
        key = challenge_key("recovery", email, user)
        # Consume inside the password transaction. A failure rolls back the deletion.
        proof = sql(
            db,
            """delete from ob_codes where challenge=:key and remaining=1
                         and expires>clock_timestamp() returning proof""",
            key=key,
        ).scalar()
        if not proof or not hmac.compare_digest(proof, digest(x.code)):
            raise HTTPException(400, "Код неверный или истёк")
        uid = user["id"]
        sql(
            db,
            "update users set password=:password where id=:uid",
            password=hasher.hash(x.new_password),
            uid=uid,
        )
        sql(db, "delete from user_sessions where uid=:uid", uid=uid)
        audit(db, uid, "ob.recovery.reset")
        security_mail.enqueue(db, uid, "recovery")
        return {"ok": True}

    def sending(req, email):
        if not options()["email_codes"]:
            raise HTTPException(403, "Отправка кодов отключена")
        limit("ob:code:" + req.client.host, 15, 600)
        limit("ob:send:" + digest(email), 3, 600)

    @router.post("/openbrand/account/email/code")
    def request_email_change(x: EmailChange, req: Request, u: User, db: DB):
        require_native()
        if not options()["email_codes"]:
            raise HTTPException(403, "Отправка кодов отключена")
        email = x.email.lower()
        user = checked_owner(db, u, x.password, "email")
        if email == u["email"] or account(db, email):
            raise HTTPException(409, "Адрес недоступен")
        sending(req, email)
        key = challenge_key("email", u["email"], user)
        deliver(db, email, key, "Смена адреса входа", binding=digest(u["csrf"] + email))
        audit(db, u["id"], "ob.account.email_requested")
        return {"ok": True}

    @router.post("/openbrand/account/email")
    def change_email(x: EmailConfirmation, u: User, db: DB):
        require_native()
        if not options()["email_codes"]:
            raise HTTPException(403, "Подтверждение почты отключено")
        limit(f"ob:email:confirm:{u['id']}", 12, 600)
        email = x.email.lower()
        user = account(db, u["email"], lock=True)
        if not recoverable(user) or user["id"] != u["id"]:
            raise HTTPException(401, "Требуется вход")
        key = challenge_key("email", u["email"], user)
        if not consume(db, key, x.code, binding=digest(u["csrf"] + email)):
            return invalid_code()
        security_mail.enqueue(db, u["id"], "email")
        # Match the lock order of registration and invitation acceptance.
        sql(db, "delete from ob_codes where challenge=:key", key=challenge_key("register", email))
        sql(db, "delete from ob_invites where email=:email", email=email)
        try:
            sql(
                db,
                "update users set email=:email,email_verified_at=now() where id=:uid",
                email=email,
                uid=u["id"],
            )
        except IntegrityError as exc:
            if getattr(exc.orig, "sqlstate", None) != "23505":
                raise
            raise HTTPException(409, "Адрес недоступен") from None
        # Returning to the original address must not reactivate old credentials.
        keys = [challenge_key(action, u["email"], user) for action in ("reset", "verify", "recovery")]
        sql(db, "delete from ob_codes where challenge=any(:keys)", keys=keys)
        sql(db, "delete from user_sessions where uid=:uid", uid=u["id"])
        audit(db, u["id"], "ob.account.email_changed")
        sql(
            db,
            "delete from ob_report_mail where project in (select id from ob_projects where owner=:uid)",
            uid=u["id"],
        )
        return {"ok": True}

    @router.post("/openbrand/account/verify/code")
    def request_confirmation(req: Request, u: User, db: DB):
        email = u["email"]
        sending(req, email)
        if not u["email_verified_at"]:
            user = account(db, email, lock=True)
            if user and user["id"] == u["id"] and not user["blocked"] and not user["pending"]:
                deliver(db, email, challenge_key("verify", email, user), "Подтверждение почты")
        return {"ok": True}

    @router.post("/openbrand/account/verify")
    def confirm(x: Confirmation, u: User, db: DB):
        if not options()["email_codes"]:
            raise HTTPException(403, "Подтверждение почты отключено")
        limit(f"ob:verify:{u['id']}", 12, 600)
        user = account(db, u["email"], lock=True)
        if not user or user["id"] != u["id"] or user["blocked"] or user["pending"]:
            raise HTTPException(401, "Требуется вход")
        if user["email_verified_at"]:
            return {"ok": True}
        if not consume(db, challenge_key("verify", u["email"], user), x.code):
            return invalid_code()
        sql(db, "update users set email_verified_at=now() where id=:uid", uid=u["id"])
        audit(db, u["id"], "ob.account.verify")
        return {"ok": True}

    @router.post("/openbrand/account/code")
    def issue(x: Challenge, req: Request, db: DB):
        if x.action == "register" and not options()["registration"]:
            raise HTTPException(403, "Регистрация отключена")
        email = x.email.lower()
        sending(req, email)
        user = account(db, email, lock=x.action == "reset")
        if x.action == "register" and user:
            return {"ok": True}
        if x.action == "reset" and (
            not user or not user["email_verified_at"] or user["blocked"] or user["pending"]
        ):
            return {"ok": True}
        subject = "Регистрация" if x.action == "register" else "Восстановление пароля"
        deliver(db, email, challenge_key(x.action, email, user), subject)
        return {"ok": True}

    @router.post("/openbrand/account")
    def complete(x: Credentials, req: Request, resp: Response, db: DB):
        policy = options()
        if not policy["registration" if x.action == "register" else "email_codes"]:
            raise HTTPException(403, "Этот способ входа недоступен")
        email = x.email.lower()
        limit("ob:account:" + req.client.host, 30, 600)
        limit("ob:address:" + digest(email), 12, 600)
        verified = policy["email_codes"]
        if verified:
            user = account(db, email, lock=True) if x.action == "reset" else None
            if x.action == "reset" and (
                not user or not user["email_verified_at"] or user["blocked"] or user["pending"]
            ):
                return invalid_code()
            if not consume(db, challenge_key(x.action, email, user), x.code):
                return invalid_code()
        password = hasher.hash(x.password)
        if x.action == "register":
            uid = create_analyst(db, email, password, verified)
        else:
            uid = sql(
                db,
                """update users set password=:password,temporary_until=null
                          where email=:email and email_verified_at is not null and not blocked and not pending
                          returning id""",
                email=email,
                password=password,
            ).scalar()
            if not uid:
                raise HTTPException(400, "Код неверный или истёк")
            sql(db, "delete from user_sessions where uid=:uid", uid=uid)
            if os.getenv("OB_NATIVE") != "1":
                sql(db, "delete from invitations where uid=:uid", uid=uid)
            security_mail.enqueue(db, uid, "reset")
        audit(db, uid, "ob.account." + x.action)
        return open_session({"id": uid}, req, resp, db)
