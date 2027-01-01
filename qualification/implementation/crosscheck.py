"""Verify the complete CLI campaign against persisted trees and original sources."""
from pathlib import Path
from statistics import median
from hashlib import sha256
from datetime import datetime
import sys
import json
import re
import tarfile


def check(condition, name):
    if not condition:
        raise ValueError(name)


def digest(data):
    return sha256(data).hexdigest()


def compact(data):
    return json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode()


def tree(path, row):
    count, stamps, files = 0, [], []

    def timestamp(match):
        stamps.append(round(datetime.fromisoformat(match[1].decode().replace("Z", "+00:00")).timestamp() * 1000))
        return b"<lastmod>TIME</lastmod>"

    for f in sorted(path.rglob("*"), key=lambda x: str(x.relative_to(path))):
        check(not f.is_symlink(), "unexpected link")
        if f.is_file():
            name = str(f.relative_to(path))
            data = f.read_bytes()
            if name == "sitemap.xml":
                data = re.sub(rb"<lastmod>([^<]+)</lastmod>", timestamp, data)
            if name.endswith(".html"):
                count += 1
            files.append([name, digest(data)])
    expected = row["render"]
    check(len(files) == expected["files"] and count == len(stamps) == expected["pages"], "pages")
    check(set(stamps) == {expected["lastmod"]} and row["start"] <= stamps[0] <= row["end"], "time")
    check(digest(compact(files)) == expected["digest"], "files")
    return len(files)


def main(app, archive, study, pin):
    check(digest(archive.read_bytes()) == "80e7806164ff700a149ad910332abd64e7d40d242d8e803e63586079863480f4", "archive")
    sources = 0
    with tarfile.open(archive) as tar:
        for f in tar:
            name = f.name.partition("/")[2]
            if f.isfile() and name.startswith("src/"):
                check(tar.extractfile(f).read() == (app / name).read_bytes(), name)
                sources += 1
    check(sources == 693, "source count")
    data = (study / "receipt.json").read_bytes()
    check(digest(data) == pin, "receipt")
    evidence = {}
    for name, expected in json.loads(data).items():
        check(Path(name).name == name, "filename")
        raw = (study / name).read_bytes()
        check(digest(raw) == expected, name)
        evidence[name] = json.loads(raw)
    root = app.parent / "outputs"
    meta = evidence["metadata.json"]
    arms = ["original", "off", "generated", "scorer"]
    jobs = ["api", "include", "typo"]
    timings = {(j, a): [] for a in arms for j in jobs}
    observations = {}
    files = trees = 0
    for i in list(range(156)) + [1000, 1001, 1002]:
        if i >= 1000:
            row = evidence["cold.json"][i-1000]
            job, arm = jobs[i-1000], "rollback"
        else:
            row = evidence[str(i)+".json"]
            block = i // 12 - 1
            job = jobs[(block + (i % 12) // 4) % 3]
            arm = arms[(block + [0, 1, 3, 2][i % 4]) % 4]
            check(row["slot"]["block"] == block, "block")
            if block >= 0:
                timings[job, arm].append(row["ns"])
        check(row["slot"]["job"] == job and row["slot"]["arm"] == arm, "order")
        check(row["before"] == row["after"] == meta["power"], "power")
        check(row["status"] == (1 if job == "typo" else 0), "exit")
        d = {"original": "base", "scorer": "score"}.get(arm, "app")
        for stream in ("stdout", "stderr"):
            text = (root / (str(i)+"."+stream)).read_text()
            text = text.replace(str(root / ("render-"+str(i))), "OUTPUT").replace(str(root / (d+".json")), "CONFIG")
            text = re.sub(r"^(\[debug\].*?)\d+ms", r"\g<1>TIME", text, flags=re.M)
            check(digest(text.encode()) == row[stream], stream)
        trace = root / ("trace-"+str(i))
        calls = [json.loads(x) for x in trace.read_text().splitlines()] if trace.exists() else []
        check(calls == row["trace"], "trace")
        if arm == "generated":
            totals = [sum(t[k]["calls"] for t in calls) for k in ["escapeHtml", "escapeRegExp"]]
            check(totals == {"api":[130585,0],"include":[374,1],"typo":[0,0]}[job], "dispatch")
        if job != "typo":
            files += tree(root / ("render-"+str(i)), row)
            trees += 1
        value = (row["stdout"],row["stderr"],(row["render"] or {}).get("digest"))
        check(value == observations.setdefault(job, value), "observable drift")
    report = evidence["report.json"]
    passes = {a: [] for a in arms}
    for (job, arm), times in timings.items():
        base = timings[job, "original"]
        check(len(times) == 12, "replication")
        ratio = median(x/y for x,y in zip(times, base))
        wins = sum(x<y for x,y in zip(times,base))
        tail = max(times)/max(base)
        passed = ratio <= .90 and wins >= 10 and tail <= 1.05
        passes[arm].append(passed)
        r = report["workloads"][job][arm]
        check(abs(r["medianMs"]-median(times)/1e6)<1e-8 and r["wins"] == wins and
              abs(ratio-r["ratio"])<1e-8 and abs(tail-r["tail"])<1e-8 and passed == r["pass"], "metrics")
    check(report["pilot"] == [a for a in ["generated", "scorer"] if all(passes[a])], "decision")
    print(json.dumps(dict(timed=144, warmups=12, rollback=3, restored=sources, trees=trees, files=files,
                          decision=report["decision"])))


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3]), sys.argv[4])
