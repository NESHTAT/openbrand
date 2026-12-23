"""Shared SQL helpers; no dependency on the web server or background queue."""

import os
from functools import lru_cache

from sqlalchemy import create_engine, text


@lru_cache(maxsize=1)
def _engine(url):
    return create_engine(url, pool_pre_ping=True, hide_parameters=True)


def get_engine():
    """Local PostgreSQL supplies its URL at startup, after module imports."""
    return _engine(os.environ["DATABASE_URL"])


def sql(db, statement, **params):
    return db.execute(text(statement), params)


def rows(db, statement, **params):
    return list(sql(db, statement, **params).mappings())
