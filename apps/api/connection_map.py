"""Undirected publication co-occurrence, not a registry of relationships."""

import re
from collections import defaultdict
from itertools import combinations

from fastapi import HTTPException

from openbrand_core.search.strategy import fingerprint, norm

from .comparison import compare
from .discoveries import MARKERS, host, marked_names, period_posts
from .stories import WINDOW, groups

EDGE_LIMIT = 100


def graph(posts, config, focus=None):
    labels = {}
    positions = defaultdict(dict)
    identities = {norm(n) for n in [config["subject"], *config["aliases"], *config["brands"]]}
    names = sorted(identities, key=lambda n: (-len(n), n))
    project = ("project", norm(config["subject"]))
    domains = [host(post) for post in posts]
    for i, post in enumerate(posts):
        body = post["body"]
        if domains[i]:
            key = ("host", domains[i])
            labels[key] = domains[i]
            positions[key][i] = 0
        # A project called "Лес" need not be mentioned separately in ООО «Лес Парк».
        masked = list(body)
        for kind, pattern in MARKERS.items():
            for value, name, match in marked_names(body, pattern):
                if value in identities:
                    continue
                start, end = match.span("name")
                masked[start:end] = "·" * (end - start)
                key = (kind, value)
                labels.setdefault(key, name)
                positions[key].setdefault(i, match.start())
        outside = norm("".join(masked))
        for name in names:
            if name not in outside:
                continue
            pattern = re.compile(r"(?<!\w)" + re.escape(name) + r"(?!\w)")
            if m := pattern.search(outside):
                labels[project] = config["subject"]
                positions[project][i] = m.start()
                break
    indices = {p["fingerprint"]: i for i, p in enumerate(posts)}
    for cluster in groups(posts, config):
        terms = cluster["terms"]
        common = sorted((w for w in terms if terms[w] >= 2), key=lambda w: (-terms[w], w))
        if not common:
            continue
        key = ("story", cluster["posts"][0]["fingerprint"])
        labels[key] = ", ".join(common[:5])
        for post in cluster["posts"]:
            positions[key][indices[post["fingerprint"]]] = 0

    def hosts(indices):
        return {domains[i] for i in indices if domains[i]}

    selected = []
    capped = False
    for kind in ("project", *MARKERS, "story", "host"):
        keys = [
            key
            for key, ids in positions.items()
            if key[0] == kind and (kind == "host" or len(hosts(ids)) >= 2)
        ]
        keys.sort(key=lambda key: (-len(hosts(positions[key])), -len(positions[key]), key))
        capped |= len(keys) > 10
        selected.extend(keys[:10])
    ids = {key: f"{key[0]}:{fingerprint(key[1])}" for key in selected}
    if focus and focus not in ids.values():
        raise HTTPException(404, "Узел не найден в выбранной версии и периоде")
    edges = []
    for a, b in combinations(selected, 2):
        if focus and focus not in (ids[a], ids[b]):
            continue
        if a[0] == b[0] == "host":
            continue
        shared = positions[a].keys() & positions[b].keys()
        if not shared:
            continue
        source = b[0] == "host"
        count = len(hosts(shared))
        if not source and count < 2:
            continue
        relation = "on_host" if source else "in_story" if b[0] == "story" else "co_mention"
        examples = []
        seen = set()
        for i in sorted(shared):
            domain = domains[i]
            if not domain or domain in seen:
                continue
            seen.add(domain)
            post = posts[i]
            offsets = sorted({positions[k][i] for k in (a, b) if k[0] not in ("story", "host")}) or [0]
            examples.append(
                {
                    "fingerprint": post["fingerprint"],
                    "created": post["created"],
                    "link": post["link"],
                    "host": domain,
                    "excerpts": [post["body"][max(0, pos - 45) : pos + 185] for pos in offsets],
                }
            )
            if len(examples) == 2:
                break
        edges.append(
            {
                "source": ids[a],
                "target": ids[b],
                "relation": relation,
                "mentions": len(shared),
                "hosts": count,
                "first_seen": posts[min(shared)]["created"],
                "last_seen": posts[max(shared)]["created"],
                "examples": examples,
            }
        )
    edges.sort(key=lambda e: (-e["hosts"], -e["mentions"], e["source"], e["target"]))
    visible = edges[:EDGE_LIMIT]
    connected = {e[k] for e in visible for k in ("source", "target")}
    nodes = [
        {
            "id": ids[k],
            "kind": k[0],
            "label": labels[k],
            "mentions": len(positions[k]),
            "hosts": len(hosts(positions[k])),
        }
        for k in selected
        if ids[k] in connected
    ]
    return {"nodes": nodes, "edges": visible, "graph_truncated": capped or len(edges) > EDGE_LIMIT}


def connections(db, project, days, focus=None):
    report = compare(db, [project], days)
    summary = report["items"][0]["current"]
    posts = period_posts(db, project, report["start"], report["end"], WINDOW + 1)
    result = {
        "version": project["version"],
        "focus": focus,
        "days": days,
        "start": report["start"],
        "end": report["end"],
        "coverage": summary["coverage"],
        "total": summary["total"],
        "nodes": [],
        "edges": [],
    }
    if len(posts) != min(summary["total"], WINDOW + 1):
        return dict(result, status="archive_changed")
    usable = [p for p in posts[:WINDOW][::-1] if p["label"] != "irrelevant"]
    result.update(graph(usable, project["config"], focus))
    partial = summary["coverage"] != "complete" or len(posts) > WINDOW or result["graph_truncated"]
    return dict(
        result,
        status="partial" if partial else "evaluated",
        examined=len(usable),
        excluded=min(WINDOW, len(posts)) - len(usable),
        truncated=len(posts) > WINDOW,
    )
