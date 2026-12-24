"""Observed comparisons and lexical stories in two closed monitoring periods."""

import re
from collections import defaultdict
from datetime import timedelta
from itertools import islice

from openbrand_core.search.strategy import norm
from openbrand_core.storage.database import rows

from .comparison import compare
from .propagation import hostname
from .stories import STOP, WINDOW, groups, ignored_words, similarity, story_terms

CONNECTOR = re.compile(
    r"\s+(?:vs\.?|versus|против|или|сравнили с|сравнивают с|конкурирует с|compared (?:to|with))\s+",
    re.IGNORECASE,
)
NAME = (
    r"""(?:«[\w][\w &+-]{1,78}»|"[\w][\w &+-]{1,78}"|[А-ЯЁA-Z][\w+-]{1,47}(?: [А-ЯЁA-Z][\w+-]{1,47}){0,2})"""
)
RIGHT = re.compile(NAME + r"(?![\w@/]|[.]\w)")
LEFT = re.compile(r"(?<![\w@/.])" + NAME + r"$")
QUOTED = r'(?:«[\w][\w &+-]{1,78}»|"[\w][\w &+-]{1,78}")'
PERSON = r"[А-ЯЁA-Z][а-яёa-z]{1,35}(?:-[А-ЯЁA-Z][а-яёa-z]{1,35})?"
MARKERS = {
    "organizations": re.compile(
        r"\b(?P<marker>(?i:компания|организация|группа компаний|фонд|ассоциация|"
        r"корпорация|холдинг|банк|стартап|поставщик|производитель|ооо|пао|ао|company|foundation|startup))\s+"
        rf"(?P<name>{NAME})(?![\w@/]|[.]\w)"
    ),
    "speakers": re.compile(
        r"\b(?P<marker>(?i:директор|президент|основатель|основательница|председатель|спикер|"
        r"эксперт|экспертка|аналитик|руководитель|профессор|CEO|founder|director))\s+"
        rf"(?P<name>{PERSON} {PERSON}(?: {PERSON})?)(?![\w@/]|[.]\w)"
    ),
    "themes": re.compile(
        r"\b(?P<marker>(?i:тема|тему|теме|вопрос|проблема|проблему|topic|theme))\s*:?\s*"
        rf"(?P<name>{QUOTED})"
    ),
}


def comparisons(body, identities, excluded):
    """Require the project name on one side of an explicit comparison."""
    found = {}
    for marker in islice(CONNECTOR.finditer(body), 8):
        before, after = body[: marker.start()], body[marker.end() :]
        left, right = norm(before.rstrip('»"')), norm(after.lstrip('«"'))
        match = None
        if any(
            left.endswith(name) and (len(left) == len(name) or not left[-len(name) - 1].isalnum())
            for name in identities
        ):
            match = RIGHT.match(after)
        elif any(
            right.startswith(name) and (len(right) == len(name) or not right[len(name)].isalnum())
            for name in identities
        ):
            match = LEFT.search(before)
        if not match:
            continue
        name = match.group().strip('«»"').strip()
        key = norm(name)
        if key in excluded or key in STOP or key in {"да", "нет", "не"} or not any(c.isalpha() for c in name):
            continue
        found.setdefault(key, (name, marker.start()))
    return found


def host(post):
    return hostname(post["link"]) or hostname(post["source"])


def examples(matches):
    result = {}
    for post, pos in matches:
        domain = host(post)
        if not domain or domain in result:
            continue
        result[domain] = {
            "host": domain,
            "fingerprint": post["fingerprint"],
            "link": post["link"],
            "created": post["created"],
            "excerpt": post["body"][max(0, pos - 210) : pos + 220],
        }
        if len(result) == 3:
            break
    return list(result.values())


def novelty(previous, comparable):
    if previous:
        return "seen_before"
    return "new_in_window" if comparable else "unknown"


def marked_names(body, pattern):
    for match in islice(pattern.finditer(body), 12):
        name = match["name"].strip('«»"').strip()
        key = norm(name)
        if key in STOP or not any(c.isalpha() for c in key):
            continue
        yield key, name, match


def radar(current, prior, config, comparable):
    """Names are reported as observed strings, not verified entities or affiliations."""
    known = {norm(config["subject"]), *(norm(f["value"]) for f in config["facts"])}
    for field in (
        "aliases",
        "brands",
        "products",
        "competitors",
        "regions",
        "exclude",
        "queries",
        "keywords",
        "categories",
        "goals",
    ):
        known.update(norm(s) for s in config[field])
    history = [norm(p["body"]) for p in prior]
    output = {}
    for kind, pattern in MARKERS.items():
        found = defaultdict(list)
        for post in current:
            if post["label"] == "irrelevant":
                continue
            seen = set()
            for key, name, match in marked_names(post["body"], pattern):
                if key not in known and key not in seen:
                    found[key].append((post, match.start(), name, norm(match["marker"])))
                    seen.add(key)
        ranked = []
        for key, matches in found.items():
            hosts = {h for post, *_ in matches if (h := host(post))}
            if len(hosts) >= 2:
                ranked.append((key, matches, len(hosts)))
        ranked.sort(key=lambda r: (-r[2], -len(r[1]), r[0]))
        items = []
        for key, matches, count in ranked[:30]:
            literal = re.compile(r"(?<!\w)" + re.escape(key) + r"(?!\w)")
            previous = sum(1 for text in history if key in text and literal.search(text))
            items.append(
                {
                    "name": matches[0][2],
                    "markers": sorted({m[3] for m in matches}),
                    "mentions": len(matches),
                    "hosts": count,
                    "previous_matches": previous,
                    "novelty": novelty(previous, comparable),
                    "examples": examples((p, pos) for p, pos, *_ in matches),
                }
            )
        items.sort(key=lambda item: item["novelty"] != "new_in_window")
        output[kind] = items[:10]
    return output


def candidates(current, prior, config, comparable):
    identities = {norm(x) for x in [config["subject"], *config["aliases"], *config["brands"]] if norm(x)}
    excluded = identities | {
        norm(x) for key in ("products", "competitors", "regions", "exclude") for x in config[key]
    }
    excluded.update(
        norm(f["value"])
        for f in config["facts"]
        if f["field"] in ("Головная организация", "Дочерние организации", "Официальное название")
    )
    evidence = defaultdict(list)
    names = {}
    for post in current:
        for key, (name, pos) in comparisons(post["body"], identities, excluded).items():
            evidence[key].append((post, pos))
            names.setdefault(key, name)
    prior_counts = defaultdict(int)
    for post in prior:
        for key in comparisons(post["body"], identities, excluded):
            prior_counts[key] += 1
    results = []
    for key, matches in evidence.items():
        hosts = {host(post) for post, _ in matches} - {None}
        if len(hosts) < 2:
            continue
        results.append(
            {
                "name": names[key],
                "mentions": len(matches),
                "hosts": len(hosts),
                "previous_matches": prior_counts[key],
                "novelty": novelty(prior_counts[key], comparable),
                "examples": examples(matches),
            }
        )
    return sorted(results, key=lambda x: (-x["hosts"], -x["mentions"], x["name"]))[:10]


def topics(current, prior, config, comparable):
    ignored = ignored_words(config)
    history = [(story_terms(p["body"], ignored), set(p["regions"])) for p in prior]
    results = []
    for cluster in groups(current, config):
        posts = cluster["posts"]
        hosts = {host(post) for post in posts} - {None}
        if len(hosts) < 2 and len({p["created"] for p in posts}) < 2:
            continue
        previous = sum(
            similarity(cluster["anchor"], terms) >= 0.55
            for terms, regions in history
            if not regions or not cluster["regions"] or not regions.isdisjoint(cluster["regions"])
        )
        terms = cluster["terms"]
        results.append(
            {
                "terms": sorted((t for t in terms if terms[t] >= 2), key=lambda t: (-terms[t], t))[:8],
                "mentions": len(posts),
                "negative": sum(p["sentiment"] == "negative" for p in posts),
                "hosts": len(hosts),
                "first_seen": posts[0]["created"],
                "last_seen": posts[-1]["created"],
                "previous_matches": previous,
                "novelty": novelty(previous, comparable),
                "examples": examples((post, 0) for post in posts),
            }
        )
    return sorted(results, key=lambda x: (x["novelty"] != "new_in_window", -x["mentions"], -x["hosts"]))[:10]


def discoveries(db, project, days):
    report = compare(db, [project], days)
    return inspect_periods(db, project, report["end"], days, report["items"][0])


def period_posts(db, project, start, end, cap):
    return rows(
        db,
        """select fingerprint,created,left(coalesce(item->>'body',''),1200) as body,
                  item->>'source' as source,item->>'link' as link,item->>'sentiment' as sentiment,
                  coalesce(item->'regions','[]'::jsonb) as regions,f.label
             from ob_mentions left join ob_relevance f using(project,fingerprint)
             where project=:pid and version=:v and created>=:first and created<:until
               and item->>'source' like 'https://%'
             order by created desc,fingerprint desc limit :cap""",
        pid=project["id"],
        v=project["version"],
        first=start,
        until=end,
        cap=cap,
    )


def inspect_periods(db, project, end, days, item):
    start = end - timedelta(days=days)
    data = {
        "version": project["version"],
        "start": start,
        "end": end,
        "days": days,
        "stories": [],
        "candidates": [],
        "radar": {kind: [] for kind in MARKERS},
    }
    periods = []
    comparable = True
    for key, until in (("current", end), ("previous", start)):
        summary = item[key]
        if summary is None:
            periods.append([])
            comparable = False
            continue
        posts = period_posts(db, project, until - timedelta(days=days), until, WINDOW + 1)
        if len(posts) != min(summary["total"], WINDOW + 1):
            return dict(data, status="archive_changed")
        data[key] = {
            "coverage": summary["coverage"],
            "total": summary["total"],
            "examined": min(len(posts), WINDOW),
            "truncated": len(posts) > WINDOW,
        }
        comparable &= summary["coverage"] == "complete" and len(posts) <= WINDOW
        periods.append(posts[:WINDOW][::-1])
    current, prior = periods
    return dict(
        data,
        status="evaluated" if comparable else "partial",
        stories=topics(current, prior, project["config"], comparable),
        candidates=candidates(current, prior, project["config"], comparable),
        radar=radar(current, prior, project["config"], comparable),
    )


def digest_discoveries(db, project, end, days, current, previous):
    """Keep only short labels, counts and references in the immutable digest."""
    if current["mentions"] < 2:
        return {"status": "insufficient_data", "stories": [], "candidates": [], "radar": {}}
    periods = {
        key: {"total": period["mentions"], "coverage": period["coverage"]} if period else None
        for key, period in (("current", current), ("previous", previous))
    }
    findings = inspect_periods(db, project, end, days, periods)
    result = {"status": findings["status"]}
    result["radar"] = {
        kind: [
            {
                "name": entry["name"],
                "mentions": entry["mentions"],
                "hosts": entry["hosts"],
                "novelty": entry["novelty"],
                "fingerprints": [e["fingerprint"] for e in entry["examples"]],
            }
            for entry in entries[:3]
        ]
        for kind, entries in findings["radar"].items()
    }
    for kind, field in (("stories", "terms"), ("candidates", "name")):
        result[kind] = [
            {
                field: entry[field],
                "mentions": entry["mentions"],
                "hosts": entry["hosts"],
                "novelty": entry["novelty"],
                "fingerprints": [e["fingerprint"] for e in entry["examples"]],
            }
            for entry in findings[kind][:3]
        ]
    return result
