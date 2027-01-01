"""Independently check TypeDoc's archive, suite membership, CLI, persisted JSON and traces."""
from collections import Counter
from hashlib import sha256
from pathlib import Path
import json
import sys
import tarfile

def require(condition, label):
    if not condition:
        raise ValueError(label)

def digest(value):
    return sha256(value).hexdigest()

def encode(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode()

def main(app, archive, study, pin):
    require(digest(archive.read_bytes()) == "80e7806164ff700a149ad910332abd64e7d40d242d8e803e63586079863480f4", "archive")
    raw = (study / "journey.json").read_bytes()
    require(digest(raw) == pin, "journey")
    receipt = json.loads(raw)
    sources = {}
    with tarfile.open(archive) as tar:
        for member in tar:
            if not member.isfile():
                continue
            name = member.name.partition("/")[2]
            if name.startswith("src/"):
                data = tar.extractfile(member).read()
                require(data == (app / name).read_bytes(), name)
                sources[name] = digest(data)
    tests = sorted([name[4:], value] for name, value in sources.items()
                   if name.endswith((".test.ts", ".test.tsx")))
    require(len(tests) == 48, "test sources")
    inventory = json.loads((study / "library/scan.json").read_bytes())
    for name, value in inventory["sources"].items():
        require(sources["src/lib/" + name] == value, "library " + name)
    expected = None
    stages = {}
    for stage in ("baseline", "adoption", "rollback"):
        def evidence(name):
            return app.parent / (stage + "-" + name)
        r = receipt["stages"][stage]
        require(r == json.loads((study / (stage + ".json")).read_bytes()), stage)
        report = json.loads(evidence("tests.json").read_bytes())
        titles = [sorted(t["fullTitle"] for t in report[group]) for group in ("passes", "pending")]
        require(not report["failures"] and list(map(len, titles)) == [1059, 4], "Mocha outcomes")
        require(Counter(t["fullTitle"] for t in report["tests"]) == Counter(sum(titles, [])), "missing test")
        require(digest(encode(titles)) == r["titles"], "titles")
        # Only the first, separately pinned historical run omitted TSX from its online checksum.
        covered = tests
        if pin == "4d93cf32f9b386d968e49686755cfb73f7bff0ead750031ed6fdeb3c6aa9f4c1":
            covered = [t for t in tests if t[0].endswith(".ts")]
        require(digest(encode(covered)) == r["files"], "instrumented tests")
        document = evidence("doc.json").read_bytes()
        require(digest(document) == r["detail"]["document"], "document")
        require("getSimilarValues" in [x["name"] for x in json.loads(document)["children"]], "API")
        error = r["detail"]["cliError"]
        require(error in evidence("cli.log").read_text() and "entryPoints" in error, "CLI")
        probe = json.loads(evidence("probe.log").read_bytes())
        require(probe["checks"] == 816, "probe count")
        require(digest(encode([probe["sha256"], error, digest(document)])) == r["observations"], "probe digest")
        current = (titles, document, error, probe["sha256"])
        if expected is not None:
            require(current == expected, "behavior drift")
        expected = current
        calls = {}
        for kind in ["cli", "suite", "probe"]:
            trace = evidence(kind + ".jsonl")
            rows = [json.loads(x) for x in trace.read_text().splitlines()] if trace.exists() else []
            require(rows == r["detail"][kind], "trace")
            calls[kind] = sum(t["batches"] for t in rows)
        require(sum(calls.values()) == r["nativeCalls"], "native dispatch")
        if stage == "adoption":
            require(min(calls.values()) > 0 and probe["rollback"] == "verified", "live rollback")
        else:
            require(sum(calls.values()) == 0, "unexpected native calls")
        stages[stage] = dict(calls=calls, testDigests=len(covered), checks=probe["checks"])
    print(json.dumps(dict(sourceFiles=len(sources), testFiles=len(tests), passed=len(titles[0]),
                          pending=titles[1], document=digest(document), stages=stages)))

if __name__ == "__main__":
    main(*map(Path, sys.argv[1:4]), sys.argv[4])
