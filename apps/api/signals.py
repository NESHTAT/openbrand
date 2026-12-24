"""Compare newly collected texts, not publication dates or estimated audience."""

from statistics import median

from openbrand_core.storage.database import rows
from .reprints import Reprints


class Breakdown:
    """Count each deduplicated publication once per label, before sample truncation."""

    def __init__(self):
        self.counts = {name: {} for name in ("sources", "categories", "events", "regions")}
        self.examples = {}
        self.samples = []
        self.reprints = Reprints()
        self.groups = set()

    def add(self, item, key):
        self.groups.add(self.reprints.group(key, item["body"]))
        negative = item["sentiment"] == "negative"
        example = {
            "fingerprint": key,
            "excerpt": item["body"][:180],
            "link": item["link"],
            "sentiment": item["sentiment"],
        }
        if len(self.samples) < 3 or (negative and self.samples[-1]["sentiment"] != "negative"):
            self.samples.insert(0 if negative else len(self.samples), example)
            del self.samples[3:]
        for group, counts in self.counts.items():
            labels = [item["source"]] if group == "sources" else item[group]
            for label in set(labels):
                bucket = counts.setdefault(label, {"total": 0, "negative": 0})
                bucket["total"] += 1
                bucket["negative"] += negative
                if bucket["total"] == 1 or (negative and bucket["negative"] == 1):
                    self.examples[group, label] = example

    def compare(self, signal, baseline):
        # Older installations have totals but no per-label observations.
        if any(not row["breakdown"] for row in baseline):
            return None
        drivers = {kind: {} for kind in signal["kinds"]}
        for group, counts in self.counts.items():
            for kind, groups in drivers.items():
                ranked = []
                for label, current in counts.items():
                    history = [row["breakdown"][group].get(label, {}) for row in baseline]
                    if kind == "volume_spike":
                        typical = median(h.get("total", 0) for h in history)
                        growth = current["total"] - typical
                        if current["total"] < 2 or growth <= 0:
                            continue
                        metrics = {"median_total": typical, "increase": growth}
                    else:
                        # Same denominator as the signal: all relevant texts, not just this label.
                        previous = sum(h.get("negative", 0) for h in history)
                        share = current["negative"] / signal["total"]
                        prior_share = previous / signal["baseline_total"]
                        growth = share - prior_share
                        if current["negative"] < 2 or growth <= 0:
                            continue
                        metrics = {
                            "negative_of_all": share,
                            "baseline_negative_of_all": prior_share,
                            "increase_pp": round(100 * growth, 2),
                        }
                    ranked.append(
                        (
                            growth,
                            label,
                            {**current, **metrics, "label": label, "example": self.examples[group, label]},
                        )
                    )
                ranked.sort(key=lambda entry: (-entry[0], entry[1]))
                groups[group] = [entry[2] for entry in ranked[:3]]
        return drivers


def assess(db, pid, version, now, interval, result, complete, breakdown):
    history = rows(
        db,
        """select id,created,result->'signal'->>'status' as status,
                  (result->>'relevant')::int as total,(result->>'negative')::int as negative,
                  result->'breakdown' as breakdown,
                  (result->'signal'->>'distinct_texts')::int as distinct_texts
             from ob_runs where project=:pid and version=:v and not trial and result ? 'signal'
             order by id desc limit 7""",
        pid=pid,
        v=version,
    )
    total, negative = result["relevant"], result["negative"]
    signal = {
        "status": "warming_up",
        "kinds": [],
        "total": total,
        "distinct_texts": len(breakdown.groups),
        "likely_reprints": total - len(breakdown.groups),
        "negative": negative,
        "negative_share": negative / total if total else None,
    }
    if not complete:
        signal["status"] = "incomplete"
        return signal
    if not history or history[0]["status"] == "incomplete":
        signal["status"] = "initial" if not history else "recovery"
        return signal
    elapsed = (now - history[0]["created"]).total_seconds()
    if not 0.75 * interval * 60 <= elapsed <= 1.5 * interval * 60:
        signal["status"] = "irregular_interval"
        return signal

    baseline = []
    for row in history:
        if row["status"] not in ("warming_up", "evaluated"):
            break
        baseline.append(row)
    signal["baseline_runs"] = [r["id"] for r in baseline]
    if len(baseline) < 3:
        return signal
    typical = median(r["total"] for r in baseline)
    typical_texts = median(r["distinct_texts"] if r["distinct_texts"] is not None else r["total"] for r in baseline)
    previous_total = sum(r["total"] for r in baseline)
    previous_negative = sum(r["negative"] for r in baseline)
    previous_share = previous_negative / previous_total if previous_total else None
    signal.update(
        status="evaluated",
        median_total=typical,
        median_distinct_texts=typical_texts,
        baseline_total=previous_total,
        baseline_negative=previous_negative,
        baseline_negative_share=previous_share,
    )
    if total >= 10 and total >= 3 * typical:
        if len(breakdown.groups) >= max(10, 3 * typical_texts):
            signal["kinds"].append("volume_spike")
        else:
            signal["reprint_driven"] = True
    if (
        previous_total >= 10
        and total >= 10
        and negative * 2 >= total
        and 4 * (negative * previous_total - previous_negative * total) >= previous_total * total
    ):
        signal["kinds"].append("negative_shift")
    if signal["kinds"]:
        signal["examples"] = breakdown.samples
        signal["drivers"] = breakdown.compare(signal, baseline)
    return signal


def recent_signals(db, project):
    history = rows(
        db,
        """select id as run,created,result->'signal' as assessment
         from ob_runs where project=:pid and version=:v and not trial and result ? 'signal'
         order by id desc limit 20""",
        pid=project["id"],
        v=project["version"],
    )
    return {
        "version": project["version"],
        "runs": len(history),
        "latest": history[0] if history else None,
        "items": [row for row in history if row["assessment"]["kinds"]],
    }
