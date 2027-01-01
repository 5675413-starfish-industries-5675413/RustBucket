"""Recompute the paired decision and resource numbers from raw launches without JS."""
import hashlib
import json
import math
from pathlib import Path
from statistics import median
import sys


def require(ok, label):
    if not ok:
        raise ValueError(label)


def check(root):
    def load(name, digest=None):
        require(Path(name).name == name, "unsafe filename")
        data = (root / name).read_bytes()
        if digest:
            require(hashlib.sha256(data).hexdigest() == digest, name)
        return json.loads(data)

    index = load("index.json")
    manifest = load("manifest.json", index["manifest"])
    plan = json.loads(Path(__file__).with_name("plan.json").read_bytes())
    require(manifest["plan"] == plan and not manifest["pilot"], "wrong series")
    require(not (root / "invalid.json").exists(), "invalid series")
    report = load("report.json")
    require(len(index["rows"]) == 24 and report["pairs"] == 12, "pair count")
    routes = ["typescript", "rust"]
    rows = {owner: [] for owner in routes}
    charge = []
    for position, (filename, digest) in enumerate(index["rows"]):
        t = load(filename, digest)
        i = position // 2
        owner = routes[(position + i) % 2]
        require((t["owner"], t["index"]) == (owner, i), "order")
        require(t["freeze"] == index["manifest"], "protocol")
        require(t["final"]["owner"] == "typescript" and t["rollback"]["calls"] == 0,
                "rollback")
        for point in (t["start"], t["end"]):
            require(point["source"] == manifest["power"]["source"], "power")
            charge.append(point["percent"])
        rows[owner].append(t["rows"])

    fields = dict(ms=lambda x: x["ms"], mainCpu=lambda x: x["mainCpu"],
                  cpu=lambda x: x["mainCpu"] + x["ffCpu"], ffCpu=lambda x: x["ffCpu"],
                  rss=lambda x: x["rss"] / 2**20, timer=lambda x: x["lag"])
    decisions = {}
    for job in ["meeting", "speech", "dense", "replay"]:
        values = {}
        for key, extract in fields.items():
            if job == "replay" and key not in ("ms", "mainCpu"):
                continue
            centers, tails = [], []
            for owner in routes:
                groups = [[extract(x) for x in launch if x["id"] == job]
                          for launch in rows[owner]]
                require(all(len(g) == 3 for g in groups), "incomplete launch")
                centers.append([median(g) for g in groups])
                tails.append(sorted(v for g in groups for v in g)[34])  # rank 35 of 36
            a, b = centers
            calculated = dict(p95ts=tails[0], p95rust=tails[1])
            if key != "timer":
                ratios = [y / x for x, y in zip(a, b)]
                calculated.update(ts=median(a), rust=median(b), paired=median(ratios),
                                  wins=sum(x < 1 for x in ratios), ratios=ratios,
                                  range=[min(ratios), max(ratios)])
            require(calculated == report["stats"][job][key], (job, key))
            values[key] = calculated
        wall = values["ms"]
        if job != "replay":
            passed = (wall["paired"] <= .90 and wall["wins"] >= 10
                      and wall["p95rust"] <= wall["p95ts"] * 1.05
                      and values["cpu"]["paired"] <= 1.05
                      and values["rss"]["rust"] - values["rss"]["ts"] <= 10
                      and values["timer"]["p95rust"] - values["timer"]["p95ts"] <= 2)
            require(passed == report["stats"][job]["screen"], job)
            decisions[job] = passed
        # Central sign interval. Coverage assumes independent continuous pair ratios.
        ordered = sorted(wall["ratios"])
        print(job, "paired median", round(wall["paired"], 5), "wins", wall["wins"],
              "ranks 3–10", [round(ordered[i], 5) for i in (2, 9)])
    decision = ("investigate-rust" if decisions["meeting"] and decisions["speech"]
                else "retain-typescript")
    require(report["decision"] == decision, "decision")
    print(decision, manifest["power"]["source"], min(charge), max(charge),
          "interval coverage", 1 - 2 * sum(math.comb(12, i) for i in range(3)) / 4096)


if __name__ == "__main__":
    check(Path(sys.argv[1]))
