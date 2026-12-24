"""Pairwise coverage of selected projects, separating shared texts from similar stories."""

from itertools import combinations

from openbrand_core.storage.database import rows

from .comparison import compare
from .cross_project import network
from .propagation import hostname
from .reputation import score
from .stories import WINDOW, groups, words

CAP = WINDOW // 2


def example(post):
    return {
        "project": post["project"],
        "fingerprint": post["fingerprint"],
        "created": post["created"],
        "sentiment": post["sentiment"],
        "excerpt": post["body"][:180],
        "link": post["link"],
    }


def matched_feeds(left, right, feeds, complete):
    """Compare first observations from identical fixed feeds, not search templates."""

    def fixed(project):
        return {
            (s["kind"], s["url"])
            for s in project["config"]["sources"]
            if s["kind"] not in ("search", "search_rss", "file") and s["approved"] and not s["auth_required"]
        }

    urls = sorted({url for _, url in fixed(left) & fixed(right)})
    if not urls:
        return {"status": "no_common_feeds", "urls": [], "items": []}
    items = []
    for project in (left, right):
        selected = [row for row in feeds if row["project"] == project["id"] and row["source"] in urls]
        total = sum(row["total"] for row in selected)
        negative = sum(row["negative"] for row in selected)
        items.append(
            {
                "project": project["id"],
                "total": total,
                "negative": negative,
                "negative_share": negative / total if complete and total else None,
            }
        )
    denominator = sum(i["total"] for i in items)
    for item in items:
        item["share"] = item["total"] / denominator if complete and denominator else None
    return {"status": "evaluated" if complete else "incomplete_coverage", "urls": urls, "items": items}


def common_stories(left, right, samples):
    # Exclude exact matches even when only one copy fits the other project's sample.
    a, b = left["id"], right["id"]
    posts = [p for p in samples[a] if b not in p["also_in"]]
    posts.extend(p for p in samples[b] if a not in p["also_in"])
    posts.sort(key=lambda p: (p["created"], p["fingerprint"]))
    names = [
        name
        for project in (left, right)
        for name in (
            project["config"]["subject"],
            *project["config"]["aliases"],
            *project["config"]["brands"],
        )
    ]
    stories = []
    for cluster in groups(posts, {"subject": names[0], "aliases": names[1:], "brands": []}):
        members = cluster["posts"]
        if len({p["project"] for p in members}) < 2:
            continue
        sides = []
        terms = cluster["anchor"].copy()
        for pid in (a, b):
            part = [p for p in members if p["project"] == pid]
            terms.intersection_update(words(part[0]["body"]))
            sides.append(
                {
                    "project": pid,
                    "total": len(part),
                    "negative": sum(p["sentiment"] == "negative" for p in part),
                    "positive": sum(p["sentiment"] == "positive" for p in part),
                    "example": example(part[0]),
                }
            )
        common = sorted(terms, key=lambda w: (-cluster["terms"][w], w))[:8]
        stories.append(
            {
                "terms": common,
                "sides": sides,
                "total": len(members),
                "first_seen": members[0]["created"],
                "last_seen": members[-1]["created"],
            }
        )
    stories.sort(key=lambda s: (-s["total"], s["first_seen"]))
    return {"count": len(stories), "items": stories[:5]}


def overlap(db, projects, report):
    params = {
        "ids": [p["id"] for p in projects],
        "versions": [p["version"] for p in projects],
        "start": report["start"],
        "end": report["end"],
    }
    # At most 31 different membership sets for five projects.
    counts = rows(
        db,
        """with texts as (
             select fingerprint,array_agg(project order by project) as members
             from ob_mentions join unnest(cast(:ids as int[]),cast(:versions as int[]))
                  chosen(project,version) using(project,version)
             where created>=:start and created<:end and item->>'source' like 'https://%'
             group by fingerprint
           ) select members,count(*) as total,min(fingerprint) as sample
             from texts group by members order by members""",
        **params,
    )
    totals = {i["id"]: i["current"]["total"] for i in report["items"]}
    if any(sum(r["total"] for r in counts if pid in r["members"]) != n for pid, n in totals.items()):
        return {"status": "archive_changed"}
    feeds = rows(
        db,
        """select project,item->>'source' as source,count(*) as total,
                  count(*) filter(where item->>'sentiment'='negative') as negative
             from ob_mentions join unnest(cast(:ids as int[]),cast(:versions as int[]))
                  chosen(project,version) using(project,version)
             where created>=:start and created<:end and item->>'source' like 'https://%'
             group by 1,2""",
        **params,
    )
    if any(sum(r["total"] for r in feeds if r["project"] == pid) != n for pid, n in totals.items()):
        return {"status": "archive_changed"}
    complete = {i["id"] for i in report["items"] if i["current"]["coverage"] == "complete"}
    samples = {pid: [] for pid in totals}
    for row in rows(
        db,
        """with chosen as (
             select * from unnest(cast(:ids as int[]),cast(:versions as int[])) c(project,version)
           )
           select c.project,m.fingerprint,m.created,left(coalesce(m.item->>'body',''),1200) as body,
                  m.item->>'link' as link,m.item->>'source' as source,f.label,
                  m.item->>'sentiment' as sentiment,coalesce(m.item->'regions','[]'::jsonb) as regions,
                  array(select x.project from ob_mentions x join chosen using(project,version)
                        where x.fingerprint=m.fingerprint and x.project<>c.project
                          and x.created>=:start and x.created<:end and x.item->>'source' like 'https://%') as also_in
           from chosen c cross join lateral (
             select fingerprint,created,item from ob_mentions
               where project=c.project and version=c.version and created>=:start and created<:end
                 and item->>'source' like 'https://%'
               order by created desc,fingerprint desc limit :cap
           ) m left join ob_relevance f on f.project=c.project and f.fingerprint=m.fingerprint
           order by m.created desc,m.fingerprint desc,c.project""",
        cap=CAP,
        **params,
    ):
        samples[row["project"]].append(row)
    if any(len(samples[pid]) != min(CAP, n) for pid, n in totals.items()):
        return {"status": "archive_changed"}
    pairs = []
    for left, right in combinations(projects, 2):
        a, b = left["id"], right["id"]
        shared = [r for r in counts if a in r["members"] and b in r["members"]]
        same = sum(r["total"] for r in shared)
        union = totals[a] + totals[b] - same
        hosts = [
            {h for p in samples[pid] if (h := hostname(p["link"]) or hostname(p["source"]))} for pid in (a, b)
        ]
        pairs.append(
            {
                "projects": [a, b],
                "shared_texts": same,
                "union": union,
                "shared_fraction": same / union if union else None,
                "shared_fingerprint": shared[0]["sample"] if shared else None,
                "only_left": totals[a] - same,
                "only_right": totals[b] - same,
                "matched_feeds": matched_feeds(left, right, feeds, a in complete and b in complete),
                "sample": {
                    "sizes": [len(samples[a]), len(samples[b])],
                    "truncated": max(totals[a], totals[b]) > CAP,
                    "common_hosts": sorted(hosts[0] & hosts[1])[:10],
                    "left_hosts_only": sorted(hosts[0] - hosts[1])[:10],
                    "right_hosts_only": sorted(hosts[1] - hosts[0])[:10],
                    "stories": common_stories(left, right, samples),
                },
            }
        )
    unique = sum(r["total"] for r in counts)
    # Split each text once across all matching projects, including three-way overlaps.
    weighted = {}
    for item in report["items"]:
        pid = item["id"]
        weight = sum(r["total"] / len(r["members"]) for r in counts if pid in r["members"])
        weighted[str(pid)] = weight / unique if unique and item["share"] is not None else None
    return {
        "status": "evaluated",
        "unique_texts": unique,
        "weighted_shares": weighted,
        "sample_limit_per_project": CAP,
        "network": network(projects,samples,totals,complete),
        "pairs": pairs,
    }


def competitive_report(db, projects, days, include_overlap):
    report = compare(db, projects, days)
    for item in report["items"]:
        current, previous = score(item["current"]), score(item["previous"])
        change = None
        if current["index"] is not None and previous["index"] is not None:
            change = round(current["index"] - previous["index"], 2)
        item["reputation"] = {
            "current": current["index"],
            "previous": previous["index"],
            "change_points": change,
            "current_reasons": current["reasons"],
            "previous_reasons": previous["reasons"],
        }
    if include_overlap:
        report["overlap"] = overlap(db, projects, report)
    return report
