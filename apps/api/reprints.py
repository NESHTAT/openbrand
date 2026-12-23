"""Conservative, run-local estimates. Keep every distinct publication in the archive."""

import re
from collections import defaultdict


class Reprints:
    def __init__(self):
        self.anchors = defaultdict(list)
        self.keys = {}

    def group(self, key, body):
        if key in self.keys:
            return self.keys[key]
        words = re.findall(r"\w+", body.casefold().replace("ё", "е"))
        # Skip headlines and bound the comparison cost even for very long articles.
        if 20 <= len(words) <= 512:
            guard = tuple(w for w in words if w in ("не", "нет", "без", "not", "no") or re.search(r"\d", w))
            phrases = set(zip(words, words[1:], words[2:], words[3:]))
            if len(phrases) >= 16:
                # Only compare to the first text in a group: no transitive chains.
                for anchor, original in self.anchors[guard]:
                    larger = max(len(phrases), len(original))
                    if min(len(phrases), len(original)) * 5 < larger * 4:
                        continue
                    if len(phrases & original) * 5 >= larger * 4:
                        self.keys[key] = anchor
                        return anchor
                self.anchors[guard].append((key, phrases))
        self.keys[key] = key
        return key
