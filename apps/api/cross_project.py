"""Co-mentions and multi-project observations, without inferred causal links."""

import re
from collections import Counter, defaultdict
from itertools import combinations

from openbrand_core.search.strategy import norm

from .propagation import hostname
from .stories import WINDOW, groups, ignored_words, story_terms


def host(post):
    return hostname(post["link"]) or hostname(post["source"])


def identities(projects):
    owners = defaultdict(set)
    for project in projects:
        cfg = project["config"]
        for value in [cfg["subject"], *cfg["aliases"], *cfg["brands"]]:
            if name := norm(value):
                owners[name].add(project["id"])
    return owners


def co_mentions(posts, owners):
    # Require the text to be retained in both projects. A shared alias or
    # a short name embedded in another project's longer name is insufficient.
    by_text = defaultdict(dict)
    for post in posts:
        if post["also_in"]:
            by_text[post["fingerprint"]][post["project"]] = post
    pairs = defaultdict(list)
    for fp, members in by_text.items():
        if len(members) < 2:
            continue
        text = norm(next(iter(members.values()))["body"])
        spans = defaultdict(list)
        for name, ids in owners.items():
            if len(ids) != 1 or name not in text:
                continue
            pid = next(iter(ids))
            if pid not in members:
                continue
            for match in re.finditer(r"(?<!\w)" + re.escape(name) + r"(?!\w)", text):
                spans[pid].append(match.span())
        for a, b in combinations(sorted(spans), 2):
            left, right = min(spans[a], key=lambda s: s[1]), max(spans[b])
            if left[1] > right[0]:
                left, right = max(spans[a]), min(spans[b], key=lambda s: s[1])
            if left[1] > right[0] and right[1] > left[0]:
                continue
            pairs[a, b].append(
                {
                    "fingerprint": fp,
                    "observations": [
                        {
                            "project": pid,
                            "link": members[pid]["link"],
                            "created": members[pid]["created"],
                            "name": text[start:end],
                            "context": text[max(0, start - 60) : end + 60],
                        }
                        for pid, (start, end) in ((a, left), (b, right))
                    ],
                }
            )
    return [
        {"projects": list(pair), "texts": len(items), "examples": items[:3]}
        for pair, items in sorted(pairs.items())
    ]


def network(projects, samples, totals, complete):
    cap = WINDOW // len(projects)
    posts = [p for items in samples.values() for p in items[:cap] if p["label"] != "irrelevant"]
    posts.sort(key=lambda p: (p["created"], p["fingerprint"], p["project"]))
    owners = identities(projects)
    partial = sorted(
        pid for pid, n in totals.items() if pid not in complete or n > min(cap, len(samples[pid]))
    )
    # Do not let an identical publication act as evidence for distinct stories.
    unique = [p for p in posts if not p["also_in"]]
    stories = []
    config = {"subject": "", "aliases": list(owners), "brands": []}
    ignored = ignored_words(config)
    for cluster in groups(unique, config):
        sides = defaultdict(list)
        for post in cluster["posts"]:
            sides[post["project"]].append(post)
        if len(sides) < 2:
            continue
        timeline = []
        negative_projects = []
        negative_hosts = set()
        spread = Counter()
        for pid, members in sides.items():
            spread.update({word for p in members for word in story_terms(p["body"], ignored)})
            negative = [p for p in members if p["sentiment"] == "negative"]
            if len(negative) >= 2:
                negative_projects.append(pid)
                negative_hosts.update(h for p in negative if (h := host(p)))
            timeline.append(
                {
                    "project": pid,
                    "first_seen": members[0]["created"],
                    "last_seen": members[-1]["created"],
                    "mentions": len(members),
                    "negative": len(negative),
                    "first_negative": negative[0]["created"] if negative else None,
                    "examples": [
                        {
                            "fingerprint": p["fingerprint"],
                            "created": p["created"],
                            "link": p["link"],
                            "sentiment": p["sentiment"],
                            "excerpt": p["body"][:180],
                        }
                        for p in (negative or members)[:2]
                    ],
                }
            )
        timeline.sort(key=lambda s: (s["first_seen"], s["project"]))
        terms = cluster["terms"]
        stories.append(
            {
                "terms": sorted(
                    (t for t in terms if spread[t] >= 2), key=lambda t: (-spread[t], -terms[t], t)
                )[:8],
                "timeline": timeline,
                "mentions": len(cluster["posts"]),
                "negative_projects": sorted(negative_projects),
                "negative_hosts": len(negative_hosts),
                "negative_host_examples": sorted(negative_hosts)[:5],
                "review": None if partial else len(negative_projects) >= 2 and len(negative_hosts) >= 2,
            }
        )
    stories.sort(
        key=lambda s: (not s["review"], -len(s["timeline"]), -s["mentions"], s["timeline"][0]["first_seen"])
    )
    return {
        "status": "partial" if partial else "evaluated",
        "limited_projects": partial,
        "sample_limit_per_project": cap,
        "examined": len(posts),
        "co_mentions": co_mentions(posts, owners),
        "story_count": len(stories),
        "stories": stories[:10],
        "review_count": None if partial else sum(s["review"] for s in stories),
    }
