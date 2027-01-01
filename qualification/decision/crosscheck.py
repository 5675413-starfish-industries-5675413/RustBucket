"""Independent recalculation of the v1 timing, dispatch and decision evidence."""
import hashlib
import json
import math
import sys
from pathlib import Path
from statistics import median


def require(condition, label):
    if not condition:
        raise ValueError(label)


def check(root, pin):
    def read(name, digest):
        require(Path(name).name == name, "filename")
        data = (root / name).read_bytes()
        require(hashlib.sha256(data).hexdigest() == digest, name)
        return json.loads(data)

    index = read("index.json", pin)
    manifest = read("manifest.json", index["manifest"])
    report = read("report.json", index["report"])
    plan = manifest["plan"]
    require(plan["schema"] == "rustbucket/decision-v1", "schema")
    names = ["original"] + (["optimized"] if plan["optimized"] else [])
    for n in plan["widths"]:
        names += [f"control-{n}", f"rust-{n}"]
    cycle = len(names) * (2 if len(names) % 2 else 1)
    blocks = cycle * math.ceil(12 / cycle)
    require(report["blocks"] == blocks and len(index["rows"]) == blocks * len(names),
            "incomplete series")
    data = {name: [] for name in names}
    for pos, (file, digest) in enumerate(index["rows"]):
        row = read(file, digest)
        arm = row["arm"]
        block = pos // len(names)
        require(len(data[arm]) == block == row["block"], "unpaired")
        require(row["host"] == manifest["host"] and
                row["startPower"] == manifest["power"] == row["endPower"], "host")
        rust = arm.startswith("rust-")
        require(row["owner"] == ("rust" if rust else "typescript") and
                row["final"] == "typescript" and row["disabled"] == rust, "owner")
        data[arm].append({o["id"]: o for o in row["observations"]})

    primary = []
    fixtures = manifest["fixtures"]["workloads"]
    require(len(fixtures) == len(report["workloads"]), "workload count")
    jobs = native = 0
    for w, result in zip(fixtures, report["workloads"]):
        name, repeat = w["id"], w["repeats"]
        require(name == result["id"], "workload order")
        metrics = {}
        for arm, launches in data.items():
            records = [launch[name] for launch in launches]
            calls = math.ceil(w["items"] / int(arm.split("-")[1])) if "-" in arm else 0
            for o in records:
                require(len(o["samples"]) == 5 and len(o["probes"]) == 3, "samples")
                require(o["rollback"] == o["output"] and o["rollbackNativeCalls"] == 0,
                        "rollback")
                require(o["callsPerJob"] == calls, "chunk count")
                expected = calls * 10 * repeat if arm.startswith("rust-") else 0
                require(o["nativeCalls"] == expected, "dispatch")
                native += expected
                jobs += 5 * repeat
            def centers(key):
                return [median(s[key] for s in o["samples"]) for o in records]
            wall, cpu = centers("ms"), centers("cpuMs")
            rss = median(centers("rssMiB"))
            windows = sorted(s["ms"] / repeat for o in records for s in o["samples"])
            tail = windows[math.ceil(.95 * len(windows)) - 1]
            row = result["arms"][arm]
            for actual, calc in [(row["ms"], median(wall) / repeat),
                                 (row["cpuMs"], median(cpu) / repeat),
                                 (row["rssMiB"], rss), (row["p95ms"], tail)]:
                require(math.isclose(actual, calc), "timing summary")
            for stage in ["prepare", "component", "finish"]:
                samples = [[p[stage] for p in o["probes"]] for o in records]
                value = row["stageMs"][stage]
                if value is None:
                    require(stage != "component" and all(x is None for g in samples for x in g),
                            "absent stage")
                else:
                    require(math.isclose(value, median(map(median, samples)) / repeat), stage)
            metrics[arm] = wall, cpu, rss, tail

        def paired(left, right):
            return median(b / a for a, b in zip(left, right))

        passes = {}
        for arm in names[1:]:
            wall, cpu, rss, tail = metrics[arm]
            refs = ["original"]
            if arm.startswith("rust-"):
                if plan["optimized"]:
                    refs.append("optimized")
                refs.append(arm.replace("rust-", "control-"))
            comparisons = result["comparisons"][arm]
            require([c["control"] for c in comparisons] == refs, "controls")
            passes[arm] = []
            for c in comparisons:
                base, base_cpu, base_rss, base_tail = metrics[c["control"]]
                ratio = paired(base, wall)
                wins = sum(a > b for a, b in zip(base, wall))
                good = (min(median(base), median(wall)) >= .5 and ratio <= .9
                        and wins >= math.ceil(blocks * 5 / 6) and tail / base_tail <= 1.05
                        and paired(base_cpu, cpu) <= 1.05 and rss - base_rss <= 10)
                require(c["pass"] == good and wins == c["wins"] and
                        math.isclose(c["ratio"], ratio), "threshold")
                passes[arm].append((ratio, good))
        for b in result["binding"]:
            width = str(b["width"])
            rust = metrics["rust-" + width][0]
            control = metrics["control-" + width][0]
            require(math.isclose(b["vsPerCall"], paired(metrics["rust-1"][0], rust))
                    and math.isclose(b["nativeVsMatchedControl"], paired(control, rust))
                    and math.isclose(b["withValidationVsOriginal"],
                                     paired(metrics["original"][0], control)), "binding")
        if w["primary"]:
            primary.append((metrics, passes, result["arms"]["original"]["componentFraction"]))

    def qualifies(arm):
        return all(ok for _, checks, _ in primary for _, ok in checks[arm])

    candidates = [n for n in names if n.startswith("rust-") or n == "optimized"]
    eligible = [n for n in candidates if n.startswith("rust-") and qualifies(n)]
    decision = "investigate"
    if not manifest["host"]["ci"] and all(median(m["original"][0]) >= .5 for m, _, _ in primary):
        if eligible and plan["optimized"]:
            decision = "pilot-rust"
            best = min(eligible, key=lambda a: max(r for _, checks, _ in primary
                                                   for r, _ in checks[a]))
            require(best == report["decision"]["strategy"], "winning width")
        elif plan["optimized"] and qualifies("optimized"):
            decision = "optimize-typescript"
        elif not any(median(m[a][0]) < .5 or checks[a][0][0] <= .9
                     for m, checks, _ in primary for a in candidates):
            if plan["widths"] or all(share < .5 for _, _, share in primary):
                decision = "retain-typescript"
    require(decision == report["decision"]["action"], "decision")
    print(plan["component"], decision, blocks, "blocks", jobs, "timed jobs",
          native, "native calls including warmups and probes")


if __name__ == "__main__":
    check(Path(sys.argv[1]), sys.argv[2])
