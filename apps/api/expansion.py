"""Observed spelling variants and nearby two-word search phrases."""

import re
from collections import defaultdict
from itertools import pairwise

from openbrand_core.search.strategy import norm

from .core import rows
from .propagation import hostname
from .stories import WINDOW, ignored_words

TOKEN = re.compile(r"\b[^\W\d_]{4,36}\b")
NAME = re.compile(r"[^\W_]+(?:[ -][^\W_]+){0,4}")


def variants(names):
    patterns = {}
    for name in names:
        key = norm(name)
        if not NAME.fullmatch(key):
            continue
        parts = re.split("[ -]", key)
        if len(parts) >= 2 and len("".join(parts)) >= 6:
            for sep in ("", "-", " "):
                variant = sep.join(parts)
                patterns[variant] = re.compile(r"(?<![\w@./])" + re.escape(variant) + r"(?![\w@/]|\.\w)")
        if len(parts) >= 3:
            short = "".join(w[0] for w in parts)
            if short.isalpha():
                patterns[short] = re.compile(r"(?<!\w)" + re.escape(key) + r" \((" + short + r")\)")
    return patterns


def observe(post, patterns, ignored):
    text = norm(post["body"])
    found = {}
    for key, pattern in patterns.items():
        if key in text and (match := pattern.search(text)):
            found["alias", key] = match.start(match.lastindex or 0)
    for name in post["identity"]:
        identity = norm(name)
        if identity not in text or not (match := re.search(r"(?<!\w)" + re.escape(identity) + r"(?!\w)", text)):
            continue
        start = match.start()
        lo = max(0, start - 96)
        hi = match.end() + 96
        for a, b in pairwise(TOKEN.finditer(text, lo)):
            if b.end() > hi:
                break
            if text[a.end() : b.start()] != " " or a.group() in ignored or b.group() in ignored:
                continue
            if a.group() == b.group() or (a.start() < match.end() and b.end() > start):
                continue
            phrase = text[a.start() : b.end()]
            found.setdefault(("phrase", phrase), a.start())
        break
    return text, found


def expansion(db, project):
    cfg = project["config"]
    names = list(dict.fromkeys([cfg["subject"], *cfg["aliases"], *cfg["brands"]]))
    existing = {norm(q) for q in cfg["queries"]}
    blocked = {norm(n) for n in names}
    ignored = ignored_words(cfg)
    for field in ("exclude", "competitors", "products", "regions", "keywords", "categories"):
        blocked.update(norm(value) for value in cfg[field])
    for value in cfg["exclude"]:
        ignored.update(norm(value).split())
    patterns = {k: v for k, v in variants(names).items() if k not in blocked}
    ignored.update(patterns)
    posts = rows(
        db,
        """select m.fingerprint,m.created,m.item->>'link' as link,m.item->>'source' as source,
                left(m.item->>'body',2400) as body,coalesce(m.item->'identity','[]') as identity,f.label
             from ob_mentions m left join ob_relevance f using(project,fingerprint)
             where m.project=:pid and m.version=:v and m.item->>'source' like 'https://%'
             order by m.created desc,m.fingerprint limit :cap""",
        pid=project["id"],
        v=project["version"],
        cap=WINDOW + 1,
    )
    evidence = defaultdict(list)
    veto = set()
    for post in posts[:WINDOW]:
        text, found = observe(post, patterns, ignored)
        if post["label"] == "irrelevant":
            veto.update(found)
            continue
        host = hostname(post["link"]) or hostname(post["source"])
        for key, pos in found.items():
            evidence[key].append(
                {
                    "fingerprint": post["fingerprint"],
                    "host": host,
                    "link": post["link"],
                    "created": post["created"],
                    "confirmed": post["label"] == "relevant",
                    "excerpt": text[max(0, pos - 100) : pos + 120],
                }
            )
    result = {
        "version": project["version"],
        "examined": min(len(posts), WINDOW),
        "truncated": len(posts) > WINDOW,
        "aliases": [],
        "queries": [],
        "base_queries": [] if existing else names,
        "query_slots": max(0, 60 - len(cfg["queries"] or names)),
        "alias_slots": 60 - len(cfg["aliases"]),
    }
    for (kind, term), matches in evidence.items():
        hosts = {p["host"] for p in matches if p["host"]}
        confirmed = sum(p["confirmed"] for p in matches)
        if (kind, term) in veto or (len(hosts) < 2 and confirmed < 2):
            continue
        query = term if kind == "alias" else f"{cfg['subject']} {term}"
        if len(query) > 180 or (kind == "phrase" and (norm(query) in existing or term in existing)):
            continue
        examples = [matches[0]]
        examples.extend([p for p in matches[1:] if p["host"] != examples[0]["host"]][:1] or matches[1:2])
        bucket = "aliases" if kind == "alias" else "queries"
        result[bucket].append(
            {
                "term": term,
                "query": query,
                "query_exists": norm(query) in existing,
                "mentions": len(matches),
                "hosts": len(hosts),
                "confirmed": confirmed,
                "examples": examples,
            }
        )
    for bucket in ("aliases", "queries"):
        result[bucket].sort(key=lambda s: (-s["confirmed"], -s["hosts"], -s["mentions"], s["term"]))
        result[bucket] = result[bucket][:10]
    return result
