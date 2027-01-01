"""Recalculate CLI measurements from the pinned trials, application tree and cold renders."""
from collections import Counter
from pathlib import Path
from statistics import median
from datetime import datetime
from hashlib import sha256
import json
import re
import sys
import tarfile


def check(condition, label):
    if not condition:
        raise ValueError(label)


def digest(data):
    return sha256(data).hexdigest()


def compact(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode()


def render(path, observation):
    files, stamps = [], []

    def sub(m):
        stamps.append(round(datetime.fromisoformat(m[1].decode().replace("Z", "+00:00")).timestamp()*1000))
        return b"<lastmod>TIME</lastmod>"

    for file in path.rglob("*"):
        check(not file.is_symlink(), "symlink")
        if file.is_file():
            name = str(file.relative_to(path))
            data = file.read_bytes()
            if name == "sitemap.xml":
                data = re.sub(rb"<lastmod>([^<]+)</lastmod>", sub, data)
            files.append([name, digest(data)])
    r = observation["render"]
    check(len(stamps) == 4 and set(stamps) == {r["stamp"]}, "sitemap timestamps")
    check(observation["start"] <= stamps[0] <= observation["end"], "launch interval")
    check(sum(name.endswith(".html") for name, _ in files) == 4, "HTML count")
    check(len(files) == r["files"] and digest(compact(sorted(files))) == r["digest"], "file digest")
    return len(files)


def main(app, archive, evidence, pin):
    check(digest(archive.read_bytes()) == "80e7806164ff700a149ad910332abd64e7d40d242d8e803e63586079863480f4", "archive")
    count = 0
    with tarfile.open(archive) as tar:
        for f in tar:
            name = f.name.partition("/")[2]
            if f.isfile() and name.startswith("src/"):
                check(tar.extractfile(f).read() == (app/name).read_bytes(), name)
                count += 1
    check(count == 693, "source count")
    receipt = (evidence/"receipt.json").read_bytes()
    check(digest(receipt) == pin, "study pin")
    records = {}
    for name, value in json.loads(receipt).items():
        check(Path(name).name == name, "unsafe filename")
        raw = (evidence/name).read_bytes()
        check(digest(raw) == value, name)
        records[name] = json.loads(raw)
    meta = records["metadata.json"]
    modes = ["original","js","scalar","eager","auto"]
    jobs = ["clean","sparse","repair","typo"]
    grouped = {(j,m):[] for j in jobs for m in modes}
    root = app.parent/"cli-trials"
    inputs = {}
    for job, missing in zip(jobs, [0,1,96]):
        for name in ["reference.md","main.ts","tsconfig.json"]:
            inputs[job+"/"+name] = (root/job/name).read_text()
        text = inputs[job+"/reference.md"]
        slugs = {s.lower().replace(" ","-") for s in re.findall(r"^## (.+)$",text,re.M)}
        links = re.findall(r"\./reference.md#([^)]*)\)", text)
        check(len(slugs)==490 and len(links)==96 and sum(x not in slugs for x in links)==missing,"fixture")
    check(digest(compact(inputs)) == meta["fixture"],"fixture hash")
    files = trees = 0
    seen, positions, adj = {}, Counter(), Counter()
    for i in [*range(420), *range(1000,1004)]:
        if i >= 1000:
            r = records["cold.json"][i-1000]
            mode, job = "rollback",jobs[i-1000]
        else:
            r = records[str(i)+".json"]
            block = i//20-1
            j = max(0,block)
            order = [modes[(x+j)%5] for x in [0,1,4,2,3]]
            if j%10>=5:
                order.reverse()
            job,mode = jobs[(j+i%20//5)%4],order[i%5]
            check(r["slot"]["block"]==block,"block")
            if block>=0:
                grouped[job,mode].append(r["ns"])
                positions[job,mode,i%5]+=1
                if i%5:
                    adj[job,order[i%5-1],mode]+=1
        check(r["slot"]["arm"]==mode and r["slot"]["job"]==job,"order")
        check(r["before"]==meta["power"]==r["after"],"power")
        check(r["status"]==(1 if job=="typo" else 0),"exit")
        for stream in ["stdout","stderr"]:
            raw = (root/(str(i)+"."+stream)).read_text()
            text = raw.replace(str(root/("render-"+str(i))),"OUTPUT").replace(str(root/job/"tsconfig.json"),"CONFIG")
            text = re.sub(r"^(\[debug\].*?)\d+ms",r"\g<1>TIME",text,flags=re.M)
            check(digest(text.encode())==r[stream],stream)
        check(text.count("anchor does not exist")==dict(clean=0,sparse=1,repair=96,typo=0)[job],"diagnostics")
        if job!="typo":
            trees+=1
            files+=render(root/("render-"+str(i)),r)
        trace=root/(str(i)+".trace")
        rows=[json.loads(x)["editDistance"] for x in trace.read_text().splitlines()] if trace.exists() else []
        check(rows==r["trace"],"trace mismatch")
        expected=dict(clean=0,sparse=491,repair=47136,typo=222)[job]
        if mode in ("original","rollback"):
            check(not rows,"unexpected trace")
        else:
            native=mode in ("scalar","eager") or mode=="auto" and job in ("sparse","repair")
            calls=expected if mode=="scalar" else dict(clean=0,sparse=8,repair=768,typo=4)[job]
            check(sum(t["loads"] for t in rows)==(int(native) if mode=="auto" else 2*int(native)),"loads")
            check(sum(t["calls"] for t in rows)==calls*int(native),"native calls")
            check(sum(t["native"]+t["js"] for t in rows)==expected,"items")
        obs=(r["stdout"],r["stderr"],(r["render"] or {}).get("digest"))
        check(obs==seen.setdefault(job,obs),"behavior drift")
    check(len(positions)==100 and set(positions.values())=={4},"position balance")
    check(len(adj)==80 and set(adj.values())=={4},"adjacency balance")
    passed=[]
    for job in jobs:
        auto=grouped[job,"auto"]
        controls=[]
        for mode in modes:
            vals=grouped[job,mode]
            check(len(vals)==20,"replicates")
            ratio=median(a/b for a,b in zip(auto,vals))
            wins=sum(a<b for a,b in zip(auto,vals))
            tail=sorted(auto)[18]/sorted(vals)[18]
            ok=ratio<=.9 and wins>=17 and tail<=1.05
            result=records["report.json"]["results"][job]["comparisons"][mode]
            check(abs(median(vals)/1e6-result["medianMs"])<1e-8 and abs(sorted(vals)[18]/1e6-result["p95Ms"])<1e-8,"times")
            check(abs(ratio-result["ratio"])<1e-8 and wins==result["wins"] and abs(tail-result["tail"])<1e-8 and ok==result["pass"],"comparisons")
            if mode in ["original","js"]:
                controls.append(ok)
        if all(controls):
            passed.append(job)
    check(records["report.json"]["qualified"]==passed,"qualified")
    print(json.dumps(dict(measured=400,warmup=20,cold=4,restoredFiles=count,trees=trees,files=files,qualified=passed)))


if __name__=="__main__":
    main(Path(sys.argv[1]),Path(sys.argv[2]),Path(sys.argv[3]),sys.argv[4])
