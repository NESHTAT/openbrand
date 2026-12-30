import hmac
import os
import re
import uuid
from typing import Annotated

from argon2.exceptions import VerificationError
from fastapi import APIRouter, Depends, FastAPI, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.security import APIKeyCookie
from prometheus_client import Counter
from pydantic import BaseModel, EmailStr, Field, StrictBool

from . import security_mail
from .core import (
    audit,
    demo,
    digest,
    engine,
    hasher,
    redis,
    rows,
    secret,
    sql,
)
from .session_info import session_info

app = FastAPI(
    title="OpenBrand × НЕШТАТ",
    version="0.1.0-beta.12",
    docs_url=None,
    redoc_url=None,
    openapi_url="/api/openapi.json",
)
r = APIRouter(prefix="/api/v1")
requests = Counter("openbrand_requests_total", "API responses", ["status"])
dummy = hasher.hash(secret())
COOKIE = "ob_demo_session" if demo else "ob_session"
session_cookie = APIKeyCookie(name=COOKIE, auto_error=False, scheme_name="Session",
    description="После входа получите csrf из GET /api/v1/auth/me. Для изменения данных передайте его в X-CSRF-Token.")


@app.exception_handler(RequestValidationError)
async def invalid(req, exc):
    return JSONResponse(
        {
            "detail": "Проверьте значения полей",
            "fields": [list(e["loc"]) for e in exc.errors()],
        },
        status_code=422,
    )


@app.middleware("http")
async def headers(req, call_next):
    if os.getenv("OB_ONLY") == "1" and req.url.path.startswith("/api/") and not (
        req.url.path.startswith("/api/v1/openbrand/")
        or req.url.path in {"/api/v1/health", "/api/v1/auth/me", "/api/v1/auth/login",
                            "/api/v1/auth/first-login", "/api/v1/auth/logout",
                            "/api/v1/auth/password", "/api/v1/auth/sessions",
                            "/api/v1/auth/sessions/revoke-others"}
        or re.fullmatch(r"/api/v1/auth/sessions/[0-9]{1,18}/revoke", req.url.path)
    ):
        return JSONResponse({"detail": "Маршрут отключён"}, status_code=404)
    resp = await call_next(req)
    resp.headers.update(
        {
            "X-Request-ID": str(uuid.uuid4()),
            "X-Content-Type-Options": "nosniff",
            "Referrer-Policy": "no-referrer",
            "X-Frame-Options": "DENY",
            "Cache-Control": "no-store",
            "Content-Security-Policy": "default-src 'self'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'",
        }
    )
    requests.labels(str(resp.status_code)).inc()
    return resp


def limit(key, n, seconds):
    if os.getenv("OB_NATIVE") == "1":
        return app.state.limiter.check(key, n, seconds)
    count = redis.eval(
        "local x=redis.call('incr',KEYS[1]); if x==1 then redis.call('expire',KEYS[1],ARGV[1]) end; return x",
        1,
        "limit:" + key,
        seconds,
    )
    if count > n:
        raise HTTPException(429, "Слишком много запросов")


def dbconn():
    with engine.begin() as db:
        yield db


DB = Annotated[object, Depends(dbconn, scope="function")]


def require_cookie(cookie: Annotated[str | None, Depends(session_cookie)]):
    if not cookie:
        raise HTTPException(401, "Требуется вход")
    return digest(cookie)


def identity(req: Request, sid: Annotated[str, Depends(require_cookie)], db: DB):
    data = rows(
        db,
        "select u.id,u.email,u.name,u.role,u.region,u.department,u.email_verified_at,s.csrf from users u join user_sessions s on s.uid=u.id where s.token=:sid and s.expires>now() and not u.blocked and not u.pending",
        sid=sid,
    )
    if not data:
        raise HTTPException(401, "Требуется вход")
    u = dict(data[0])
    if (
        req.method not in ("GET", "HEAD")
        and not hmac.compare_digest(req.headers.get("x-csrf-token","").encode(), u["csrf"].encode())
    ):
        raise HTTPException(403, "Неверный CSRF-токен")
    return u


User = Annotated[dict, Depends(identity)]


def permit(u, *roles):
    if u["role"] != "super" and u["role"] not in roles:
        raise HTTPException(403, "Недостаточно прав")


Password = Annotated[str, Field(min_length=14, max_length=128)]


class Login(BaseModel):
    email: EmailStr
    password: Annotated[str, Field(max_length=128)]
    remember_me: StrictBool = True


@r.get("/health")
def health(db: DB):
    sql(db, "select 1")
    if os.getenv("OB_NATIVE") == "1":
        return {"db": "ok", "mode": "native", "scheduler": app.state.scheduler, "demo": False}
    redis.ping()
    return {"db": "ok", "redis": "ok", "demo": demo}


def verify_login(x, req, db):
    email = x.email.lower()
    limit(req.client.host, 100, 600)
    limit(digest(email), 12, 600)
    found = rows(db, "select * from users where email=:e", e=email)
    u = found[0] if found else {}
    try:
        hasher.verify(u.get("password") or dummy, x.password)
    except VerificationError:
        if os.getenv("OB_NATIVE") == "1":
            # The caller is anonymous. Record the target only if it still owns
            # this address, and commit the event even though login failed.
            sql(
                db,
                """insert into audit_logs(uid,action,object_id)
                   select null,'ob.login.failed',id from users where id=:uid and email=:email""",
                uid=u.get("id"),
                email=email,
            )
        return None
    if u.get("blocked") or u.get("pending") or not u.get("password"):
        raise HTTPException(401, "Вход недоступен")
    # Serialize issuance with password changes, blocking and role changes.
    if not sql(
        db,
        "select id from users where id=:id and email=:email and password=:p and not blocked and not pending and (temporary_until is null or temporary_until>clock_timestamp()) for update",
        id=u["id"],
        email=email,
        p=u["password"],
    ).scalar():
        raise HTTPException(401, "Вход недоступен")
    return u


@r.post("/auth/login")
def login(x: Login, req: Request, resp: Response, db: DB):
    u = verify_login(x, req, db)
    if u is None:
        return JSONResponse({"detail": "Неверные учётные данные"}, status_code=401)
    if u["temporary_until"]:
        return {"password_change_required": True}
    return open_session(u, req, resp, db, x.remember_me)


class FirstLogin(Login):
    new_password: Password


@r.post("/auth/first-login")
def finish_first_login(x: FirstLogin, req: Request, resp: Response, db: DB):
    u = verify_login(x, req, db)
    if u is None:
        return JSONResponse({"detail": "Неверные учётные данные"}, status_code=401)
    if not u["temporary_until"]:
        raise HTTPException(409, "Войдите с постоянным паролем")
    if x.password == x.new_password or not x.new_password.strip():
        raise HTTPException(422, "Новый пароль должен отличаться от временного")
    sql(
        db,
        "update users set password=:p,temporary_until=null,email_verified_at=now() where id=:id",
        p=hasher.hash(x.new_password),
        id=u["id"],
    )
    sql(db, "delete from user_sessions where uid=:id", id=u["id"])
    if os.getenv("OB_NATIVE") != "1":
        sql(db, "delete from invitations where uid=:id", id=u["id"])
    audit(db, u["id"], "password.first_login")
    return open_session(u, req, resp, db, x.remember_me)


def open_session(u, req, resp, db, remember_me=True):
    sid, csrf = secret(), secret()
    sql(
        db,
        "delete from user_sessions where token=:old or expires<=now()",
        old=digest(req.cookies.get(COOKIE, "")),
    )
    params = {"sid": digest(sid), "id": u["id"], "csrf": csrf}
    if os.getenv("OB_NATIVE") == "1":
        sql(
            db,
            """insert into user_sessions(token,uid,csrf,expires,browser,platform)
               values(:sid,:id,:csrf,now()+interval '8 hours',:browser,:platform)""",
            **params,
            **session_info(req.headers.get("user-agent", "")),
        )
    else:
        sql(
            db,
            "insert into user_sessions(token,uid,csrf,expires) values(:sid,:id,:csrf,now()+interval '8 hours')",
            **params,
        )
    resp.set_cookie(
        COOKIE,
        sid,
        httponly=True,
        samesite="strict",
        secure=os.getenv("COOKIE_SECURE") == "1",
        max_age=28800 if remember_me else None,
    )
    audit(db, u["id"], "login")
    return {"ok": True}


@r.get("/auth/me")
def me(u: User):
    return {**u, "demo": demo, "openbrandOnly": os.getenv("OB_ONLY") == "1"}


@r.post("/auth/logout")
def logout(req: Request, resp: Response, u: User, db: DB):
    sql(db, "delete from user_sessions where token=:t", t=digest(req.cookies[COOKIE]))
    resp.delete_cookie(COOKIE)
    audit(db, u["id"], "logout")
    return {"ok": True}


@r.get("/auth/sessions")
def sessions(req: Request, u: User, db: DB):
    hints = ",browser,platform" if os.getenv("OB_NATIVE") == "1" else ""
    return rows(
        db,
        f"""select id,created,expires,token=:mine as current{hints}
            from user_sessions where uid=:id and expires>now()
            order by created desc nulls last,id desc""",
        id=u["id"],
        mine=digest(req.cookies.get(COOKIE, "")),
    )


@r.post("/auth/sessions/revoke-others")
def revoke_others(req: Request, u: User, db: DB):
    limit(f"ob:revoke:{u['id']}", 10, 60)
    mine = digest(req.cookies[COOKIE])
    sql(db, "select id from users where id=:uid for update", uid=u["id"])
    if not sql(db, "select 1 from user_sessions where token=:mine and uid=:uid and expires>now()",
               mine=mine, uid=u["id"]).scalar():
        raise HTTPException(401, "Требуется вход")
    count = sql(db, """delete from user_sessions
                    where uid=:uid and token<>:mine and expires>now()""", uid=u["id"], mine=mine).rowcount
    audit(db, u["id"], "sessions.revoke_others")
    return {"revoked": count}


@r.post("/auth/sessions/{id}/revoke")
def revoke(id: int, u: User, db: DB):
    if not sql(
        db, "delete from user_sessions where id=:id and uid=:uid", id=id, uid=u["id"]
    ).rowcount:
        raise HTTPException(404)
    audit(db, u["id"], "revoke", id)
    return {"ok": True}


class ChangePassword(BaseModel):
    old: Annotated[str, Field(max_length=128)]
    new: Password


@r.post("/auth/password")
def change_password(x: ChangePassword, u: User, db: DB, resp: Response):
    limit("password:" + str(u["id"]), 8, 600)
    try:
        hasher.verify(
            sql(
                db, "select password from users where id=:id for update", id=u["id"]
            ).scalar(),
            x.old,
        )
    except VerificationError:
        raise HTTPException(400, "Проверьте текущий пароль")
    if x.old == x.new or not x.new.strip():
        raise HTTPException(422, "Новый пароль должен отличаться от текущего")
    sql(
        db,
        "update users set password=:p where id=:id",
        p=hasher.hash(x.new),
        id=u["id"],
    )
    sql(db, "delete from user_sessions where uid=:id", id=u["id"])
    if os.getenv("OB_NATIVE") != "1":
        sql(db, "delete from invitations where uid=:id", id=u["id"])
    audit(db, u["id"], "password.change")
    security_mail.enqueue(db, u["id"], "password")
    resp.delete_cookie(COOKIE)
    return {"ok": True}


from . import accounts, openbrand

accounts.register(r, User, DB, limit, open_session)
openbrand.register(r, User, DB, permit, limit)
app.include_router(r)
