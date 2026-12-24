"""Local contrastive terms for human review, scoped to one strategy."""

import re
from collections import Counter
from typing import Literal

from fastapi import HTTPException
from pydantic import Field

from openbrand_core.search.strategy import Strict, norm

from .core import audit, rows, sql
from .stories import WINDOW, ignored_words, words

PATH = "/openbrand/projects/{pid}/relevance"


class Feedback(Strict):
    version: int = Field(ge=1, le=2147483647)
    revision: int = Field(ge=0, le=2147483646)
    fingerprint: str = Field(pattern=r"^[a-f0-9]{64}$")
    label: Literal["relevant", "irrelevant"] | None


def example(post, term):
    text = norm(post["body"])
    pos = re.search(rf"\b{re.escape(term)}\b", text).start()
    return {
        "fingerprint": post["fingerprint"],
        "link": post["link"],
        "excerpt": text[max(0, pos - 90) : pos + 120],
    }


def learning(db, project):
    config = project["config"]
    posts = rows(
        db,
        """with sample as not materialized (
        select m.fingerprint,m.item->>'link' as link,m.item->>'body' as body,m.created,f.label
        from ob_mentions m left join ob_relevance f using(project,fingerprint)
        where m.project=:pid and m.version=:v and m.item->>'source' like 'https://%'
    ), reviewed as (select * from sample where label is not null order by created desc,fingerprint limit :cap),
       pending as (select * from sample where label is null order by created desc,fingerprint limit :cap)
    select * from reviewed union all select * from pending order by created desc,fingerprint""",
        pid=project["id"],
        v=project["version"],
        cap=WINDOW + 1,
    )
    reviewed = [p for p in posts if p["label"]]
    pending = [p for p in posts if not p["label"]]
    counts = Counter(p["label"] for p in reviewed[:WINDOW])
    report = {
        "version": project["version"],
        "relevant": counts["relevant"],
        "irrelevant": counts["irrelevant"],
        "reviewed_truncated": len(reviewed) > WINDOW,
        "pending_truncated": len(pending) > WINDOW,
        "pending_examined": 0,
        "suggestions": [],
    }
    if len(reviewed) > WINDOW:
        return dict(report, status="review_limit")
    if counts["relevant"] < 2 or counts["irrelevant"] < 2:
        return dict(report, status="insufficient_labels")
    protected = ignored_words(config)
    for field in (
        "products",
        "categories",
        "keywords",
        "regions",
        "queries",
        "competitors",
        "exclude",
        "goals",
    ):
        for value in config[field]:
            protected.update(words(value))
    support = Counter()
    for p in reviewed:
        tokens = words(p["body"])
        if p["label"] == "relevant":
            protected.update(tokens)
        else:
            support.update({w for w in tokens[:100] if len(w) >= 5 and w.isalpha()})
    candidates = sorted(
        (t for t, n in support.items() if n >= 2 and t not in protected), key=lambda t: (-support[t], t)
    )[:20]
    terms = set(candidates)
    hits = {term: [] for term in candidates}
    for post in reviewed + pending[:WINDOW]:
        for term in terms.intersection(words(post["body"])):
            hits[term].append(post)
    report["pending_examined"] = min(len(pending), WINDOW)
    for term in candidates:
        negative = [p for p in hits[term] if p["label"] == "irrelevant"]
        unknown = [p for p in hits[term] if not p["label"]]
        report["suggestions"].append(
            {
                "term": term,
                "irrelevant": len(negative),
                "unreviewed": len(unknown),
                "evidence": [example(p, term) for p in negative[:2]],
                "review": [example(p, term) for p in unknown[:3]],
            }
        )
    report["suggestions"].sort(key=lambda s: (-s["irrelevant"], s["unreviewed"], s["term"]))
    report["suggestions"] = report["suggestions"][:8]
    return dict(report, status="evaluated")


def register(router, User, DB, project, owned, lock_writer, limit):
    @router.get(PATH)
    def report(pid: int, u: User, db: DB):
        limit(f"ob:learning:{u['id']}", 10, 60)
        return learning(db, project(db, u, pid))

    @router.post(PATH)
    def review(pid: int, x: Feedback, u: User, db: DB):
        limit(f"ob:feedback:{u['id']}", 60, 60)
        lock_writer(db, u)
        p = owned(db, u, pid, True)
        if p["version"] != x.version:
            raise HTTPException(409, "Версия стратегии изменилась")
        if not sql(
            db,
            """select 1 from ob_mentions where project=:pid and version=:v
                   and fingerprint=:fp and item->>'source' like 'https://%' for key share""",
            pid=pid,
            v=x.version,
            fp=x.fingerprint,
        ).scalar():
            raise HTTPException(404, "Сетевая публикация не найдена")
        if x.revision == 0:
            if x.label is None:
                raise HTTPException(422, "Укажите оценку публикации")
            query = """insert into ob_relevance(project,fingerprint,label,revision)
                     values(:pid,:fingerprint,:label,1) on conflict do nothing"""
        else:
            query = """update ob_relevance set label=:label,revision=revision+1,updated=statement_timestamp()
                     where project=:pid and fingerprint=:fingerprint and revision=:revision"""
        result = rows(db, query + " returning fingerprint,label,revision", pid=pid, **x.model_dump())
        if not result:
            raise HTTPException(409, "Оценка изменилась. Обновите ленту.")
        audit(db, u["id"], "ob.relevance." + (x.label or "clear"), pid)
        return result[0]
