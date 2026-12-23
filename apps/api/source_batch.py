"""Overlap independent reads, but consume results in project order."""

from concurrent.futures import ThreadPoolExecutor
from time import monotonic
from urllib.parse import urlsplit


def ordered_reads(sources, read, deadline, *, deferred=(), budget=None):
    """Keep up to four hosts in flight per run. Never send DB work to a worker."""
    pending = {}
    with ThreadPoolExecutor(max_workers=4, thread_name_prefix="ob-source") as pool:
        for index, (slot, source) in enumerate(sources):
            # A small evaluation budget may be exhausted by the first N sources.
            # Only prefetch slots guaranteed a share, even if every read succeeds.
            end = len(sources) if budget is None else min(len(sources), index + budget())
            hosts = {host for host, _ in pending.values()}
            for other, candidate in sources[index:end]:
                if len(pending) >= 4 or monotonic() >= deadline:
                    break
                if other in deferred or other in pending:
                    continue
                host = urlsplit(candidate.url).hostname
                if host in hosts:
                    continue
                hosts.add(host)
                pending[other] = host, pool.submit(read, other, candidate)
            job = pending.pop(slot, None)
            yield slot, source, job[1] if job else None
