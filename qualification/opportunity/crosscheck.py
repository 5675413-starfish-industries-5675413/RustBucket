"""Recalculate V8 attribution and calibration from pinned, redacted profile evidence."""
import hashlib
import json
import math
import sys
from collections import Counter
from pathlib import Path
from statistics import median


def check(condition, message):
    if not condition:
        raise ValueError(message)


def verify(root, pin):
    def get(name, digest):
        raw = (root / name).read_bytes()
        check(hashlib.sha256(raw).hexdigest() == digest, name)
        return json.loads(raw)

    index = get("index.json", pin)

    def read(name):
        return get(name, index[name])

    meta = read("manifest.json")
    report = read("report.json")
    probe = read("probe.json")
    coverage = read("coverage.json")
    candidates = meta["scan"]["candidates"]
    profiles = [read(f"cpu-{i}.json") for i in range(3)]
    computed = []
    windows = []
    for data in profiles:
        check(data["output"] == coverage["output"], "output drift")
        check(data["before"] == data["after"] == report["power"], "power")
        frames = {f["id"]: f for f in data["frames"]}
        parents = {child: node for node, f in frames.items() for child in f["children"]}
        mapping = {}
        for node, f in frames.items():
            matches = [c["id"] for c in candidates
                       if (c["file"], c["name"]) == (f["file"], f["name"])
                       and (c["line"], c["column"]) <= (f["line"], f["column"])
                       <= (c["body"]["line"], c["body"]["column"] + 1)]
            if len(matches) == 1:
                mapping[node] = matches[0]
        direct, nearest, inclusive = Counter(), Counter(), Counter()
        idle = 0
        for leaf in data["samples"]:
            node = leaf
            chain = []
            if leaf in mapping:
                direct[mapping[leaf]] += 1
            if frames[leaf]["name"] == "(idle)" and frames[leaf]["file"] is None:
                idle += 1
            seen = set()
            while node is not None:
                check(node not in seen, "profile cycle")
                seen.add(node)
                if node in mapping:
                    chain.append(mapping[node])
                node = parents.get(node)
            if chain:
                nearest[chain[0]] += 1
            inclusive.update(set(chain))
        windows.append((direct, nearest, inclusive, len(data["samples"]), idle))

    cost = {}
    if probe:
        for width in (0, 1, 64):
            groups = [r["ns"] / 512000 for r in probe["windows"]
                      if r["width"] == width and r["n"] == 512]
            check(len(groups) == 9, "calibration windows")
            cost[width] = median(groups)
            check(math.isclose(report["cost"][str(width)]["medianUs"], cost[width]),
                  "calibration median")

    for c in candidates:
        key = c["id"]
        counts = [x["count"] for x in coverage["ranges"]
                  if all(x[k] == c[k] for k in ("file", "name", "start", "end"))]
        calls = counts[0] if len(counts) == 1 else None
        hits = [dict(self=d[key], nearest=n[key], inclusive=i[key])
                for d, n, i, _, _ in windows]
        if not calls and not any(h["inclusive"] for h in hits):
            continue
        row = next(r for r in report["ranked"] if r["id"] == key)
        check(hits == row["hits"] and calls == row["calls"], "calls or frame attribution")
        shares = [i[key] / total for _, _, i, total, _ in windows]
        time_ms = median(s * p["ms"] for s, p in zip(shares, profiles))
        check(math.isclose(row["timeMs"], time_ms) and
              math.isclose(row["fraction"], median(shares)), "sample share")
        stable = sum(total - idle >= 100 and i[key] >= 10 and i[key] / total >= .05
                     for _, _, i, total, idle in windows)
        held = bool(c["reasons"] or not calls or stable < 2 or
                    c["file"] == meta["config"]["entry"])
        check(held == bool(row["reasons"]), "eligibility")
        if calls:
            check(math.isclose(row["budgetUs"], time_ms * 1000 / calls), "budget")
            if cost:
                check(math.isclose(row["oneMs"], cost[1] * calls / 1000) and
                      math.isclose(row["groupedMs"], cost[64] * math.ceil(calls / 64) / 1000),
                      "binding proxy")
        computed.append((held, -median(shares), -time_ms, key))

    check([r["id"] for r in report["ranked"]] == [r[-1] for r in sorted(computed)],
          "rank order")
    print(root.name, len(computed), "ranked,", sum(not r[0] for r in computed),
          "eligible,", sum(w[3] for w in windows), "samples")


if __name__ == "__main__":
    verify(Path(sys.argv[1]), sys.argv[2])
