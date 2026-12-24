import hashlib
import os
import secrets

from redis import Redis

from openbrand_core.storage.database import get_engine, rows, sql

from .passwords import PasswordService

__all__ = ["audit", "demo", "digest", "engine", "hasher", "issue", "redis", "rows", "scope", "secret", "sql"]

engine = get_engine()
redis = Redis.from_url(os.environ["REDIS_URL"])
hasher = PasswordService()
demo = os.getenv("OB_DEMO") == "1"

def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()

def secret():
    return secrets.token_urlsafe(32)

def audit(db, uid, action, obj=None):
    sql(db, "insert into audit_logs(uid,action,object_id) values(:uid,:action,:obj)", uid=uid, action=action, obj=obj)

def scope(u, alias):
    if u["role"] == "super":
        return "true", {}
    return f"{alias}.region=:scope_region and {alias}.department=:scope_dept", {"scope_region":u["region"],"scope_dept":u["department"]}

def issue(db, uid, token, code_hash=None):
    sql(db,"delete from invitations where uid=:uid",uid=uid)
    sql(db,"insert into invitations(token,uid,expires,code_hash) values(:t,:uid,now()+make_interval(mins=>:m),:c)",
        t=digest(token),uid=uid,m=15 if code_hash else 1440,c=code_hash)
