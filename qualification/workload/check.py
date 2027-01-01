"""Independent replay of the pinned two-application campaign (Python stdlib)."""
from collections import deque
from datetime import datetime
from hashlib import sha256
from pathlib import Path
from statistics import median
import json
import re
import sys
import tarfile

if not __debug__:
    raise ValueError("Run without -O")
root = Path(sys.argv[1])
archives = Path(sys.argv[2])
portable = (root / 'trees.json').exists()
app = root if portable else Path((root/'short').read_text().strip())
study = app / 'study'
train = app / 'training'
repeat = app/'repeat-sql' if (app/'repeat-sql').exists() else study
assert (repeat/'meta.json').read_bytes() == (study/'meta.json').read_bytes()
digest = lambda b: sha256(b).hexdigest()
load = lambda file: json.loads(file.read_bytes())
compact = lambda obj: json.dumps(obj, separators=(',', ':'), ensure_ascii=False).encode()
meta = load(study/'meta.json')
trees = load(root/'trees.json') if portable else {}
jobs = dict(clean=0, single=1, mixed=16, bulk=48, short=None, report=None)
modes = ['original', 'js', 'auto', 'adaptive', 'planned']
sql_modes = ['original', 'off', 'lazy', 'adaptive', 'planned']
assert meta['protocol'] == dict(schema='rustbucket/workload-study-v1', jobs=jobs,
                               docModes=modes, sqlModes=sql_modes, blocks=20,
                               ratio=.9, wins=17, tail=1.05)
assert meta['source'] in ['AC', 'Battery']
pins = {}
inventories = {}
for key, upstream, expected, path in [
    ('distance', 'typedoc', '80e7806164ff700a149ad910332abd64e7d40d242d8e803e63586079863480f4', app/'app'),
    ('sql', 'sql', '3c381d4bc6fb2b48e224112dd2d5703596e89107abe2ecb257732424f34b8877', root/'sqlapp')
]:
    archive = archives/(upstream+'.tgz')
    assert digest(archive.read_bytes()) == expected
    files = {}
    with tarfile.open(archive) as tar:
        for item in tar:
            name = item.name.partition('/')[2]
            if item.isfile() and (key == 'sql' or name.startswith('src/')):
                files[name] = digest(tar.extractfile(item).read())
                if not portable:
                    assert digest((path/name).read_bytes()) == files[name], name
                    base = root/'sqlbase' if key == 'sql' else app/'base'
                    assert digest((base/name).read_bytes()) == files[name]
    assert len(files) == (219 if key == 'sql' else 693)
    if portable:
        assert files == load(root/(key+'-files.json'))
    inventories[key] = len(files)
    profile = root/(key+'-profile.json')
    p = load(profile)
    pins[key] = digest(profile.read_bytes())
    assert pins[key] == load(root/(key+'-pin.json'))['profile']
    assert p['host'] == meta['machine'] and p['power'] == meta['source']
    assert p['candidate'] == digest((root/key/'candidate.json').read_bytes())
    assert p['verified'] == digest((root/key/'verified.json').read_bytes())
    for entry in p['entries']:
        assert entry['rule']['threshold'] == (1638400 if key == 'distance' else None)
    check = load(root/key/'verified.json')
    candidate = load(root/key/'candidate.json')
    before, after = [load(root/(key+'-'+stage+'.json')) for stage in ('apply','rollback')]
    assert before['source'] == candidate['after']
    assert after['source'] == candidate['before'] == files[candidate['file']]
    assert after['compiled'] == check['compiled'] != before['compiled']
    for field in ['titles', 'passes', 'pending', 'failures']:
        assert before[field] == after[field]
    assert after['passes'] == (1059 if key == 'distance' else 5922)
    assert after['pending'] == (4 if key == 'distance' else 1) and not after['failures']
    if not portable:
        assert digest((path/check['module']).read_bytes()) == check['compiled']

def route(folder, job):
    text = (folder/job/'reference.md').read_text()
    names = ['reference'] + [s.lower().replace(' ', '-') for s in re.findall(r'^## (.+)$', text, re.M)]
    links = re.findall(r'\./reference.md#([^)]*)', text)
    queries = [q for q in links if q not in names]
    assert len(set(names)) == 491 and len(links) == 96 and len(queries) == jobs[job]
    recent = deque(maxlen=32)
    work = projected = native = calls = fixed = 0
    for query in queries:
        for offset in range(0, len(names), 64):
            values = names[offset:offset+64]
            span = sum(map(len, values))
            cells = span * len(query)
            work += cells
            if work >= 65536:
                fixed += len(values)
            if len(query) < 16 or len(values) < 16 or span < 16 * len(values):
                recent.clear()
            else:
                recent.append(cells)
            if sum(recent) >= 1638400:
                native += len(values)
                calls += 1
                projected += cells
    return work, projected, native, calls, fixed

for folder, manifest in [(train,load(train/'training.json')), (study,meta['fixtures'])]:
    for name, value in manifest.items():
        assert digest((folder/name).read_bytes()) == value
        if folder == study:
            assert digest((repeat/name).read_bytes()) == value
decisions = {}
for job, count in jobs.items():
    plan = meta['plans'][job]
    key = 'sql' if count is None else 'distance'
    assert plan['profile'] == pins[key]
    profile = load(root/(key+'-profile.json'))
    for field in ['candidate','verified']:
        assert plan[field] == profile[field]
    if count is None:
        assert plan['observation'] is None
        decisions[job] = 'original'
    else:
        assert digest((train/job/'reference.md').read_bytes()) != meta['fixtures'][job+'/reference.md']
        trace = (train/('train-'+job+'.trace')).read_bytes()
        assert digest(trace) == plan['observation']
        states = [json.loads(line)['editDistance'] for line in trace.splitlines()]
        work, projected, _, _, _ = route(train, job)
        assert len(states) == 2 and sum(s['work'] for s in states) == work
        assert all(s['profile'] == pins[key] and s['mode'] == 'observe' and
                   not s['calls'] and not s['native'] and not s['loads'] for s in states)
        assert max(s['projected'] for s in states) == projected
        decisions[job] = 'workload' if projected >= 1638400 else 'original'
    assert plan['mode'] == decisions[job]
    if plan['mode'] == 'original':
        assert not plan['variables'] and not plan['exports'] and not plan['preloads']

def render(folder, record):
    stamps = []
    def normalize(match):
        stamps.append(round(datetime.fromisoformat(match[1].decode().replace('Z','+00:00')).timestamp()*1000))
        return b'<lastmod>TIME</lastmod>'
    source = study/folder
    if portable:
        items = [(k,(root/'objects'/v).read_bytes()) for k,v in trees[folder].items()]
        assert all(digest(b) == trees[folder][k] for k,b in items)
    else:
        items = [(str(f.relative_to(source)), f.read_bytes()) for f in source.rglob('*') if f.is_file()]
    outputs = []
    for name, data in items:
        if name == 'sitemap.xml':
            data = re.sub(rb'<lastmod>([^<]+)</lastmod>', normalize, data)
        outputs.append([name,digest(data)])
    r = record['render']
    assert len(outputs) == r['files'] and len(stamps) == 4 and set(stamps) == {r['stamp']}
    assert sum(name.endswith('.html') for name,_ in outputs) == r['pages'] == 4
    assert record['start'] <= r['stamp'] <= record['end']
    assert digest(compact(sorted(outputs))) == r['digest']
    return r['digest']

times, outputs, usage = {}, {}, {}
files = bypassed = 0
for i in range(636):
    if i < 630:
        block = i//30-1
        cycle = max(block, 0)
        job = list(jobs)[(cycle + i%30//5)%6]
        arms = sql_modes if jobs[job] is None else modes
        order = [arms[(n+cycle+list(jobs).index(job))%5] for n in [0,1,4,2,3]]
        if cycle%10 >= 5:
            order.reverse()
        arm, index = order[i%5], str(i)
    else:
        job = list(jobs)[i-630]
        block, arm, index = -3, 'rollback', 'rollback-'+job
    folder = repeat if jobs[job] is None and i < 630 else study
    row = load(folder/(index+'.json'))
    assert row['slot'] == dict(job=job,arm=arm,block=block)
    assert row['status'] == 0 and row['ns'] > 0 and row['before'] == meta['source'] == row['after']
    mode = decisions[job] if arm == 'planned' else arm
    assert row['mode'] == mode
    for stream in ['stdout','stderr']:
        b = (folder/(index+'.'+stream)).read_bytes()
        if portable:
            b = b.replace(b'__RB_TMP__/', b'/private/tmp/')
        assert digest(b) == row[stream]
    assert b.count(b'anchor does not exist') == (jobs[job] or 0)
    trace = folder/(index+'.trace')
    observed = [json.loads(line) for line in trace.read_bytes().splitlines()] if trace.exists() else []
    assert observed == row['trace']
    assert row['preload'] == bool(observed) == (mode not in ['original','off','rollback'])
    if jobs[job] is None:
        out = digest((folder/('out-'+index)).read_bytes())
        assert out == row['output']
        files += 1
        if observed:
            assert len(observed) == 1
            assert all(s['mode'] == mode and not s['unavailable'] for s in observed[0].values())
            assert (observed[0]['equalizeWhitespace']['native'] > 0) == (mode == 'lazy')
    else:
        out = render('out-'+index,row)
        files += row['render']['files']
        if observed:
            assert len(observed) == 2
            states = [o['editDistance'] for o in observed]
            assert all(s['mode'] == mode and not s['unavailable'] and not s['disabled'] for s in states)
            total = lambda k: sum(s[k] for s in states)
            work, projected, native, calls, fixed = route(study,job)
            assert total('work') == work
            assert total('js') + total('native') == jobs[job]*491
            if mode == 'workload':
                assert total('calls') == calls and total('native') == native and total('loads') == 1
                usage[job] = dict(js=total('js'),native=native,calls=calls)
            elif mode == 'auto':
                assert total('native') == fixed
            else:
                assert total('native') == total('loads') == 0
    observation = (out,row['stdout'],row['stderr'])
    assert outputs.setdefault(job,observation) == observation
    if block >= 0:
        times.setdefault((job,arm),[]).append(row['ns']/1e6)
        bypassed += int(arm == 'planned' and not observed)

report = load(repeat/'report.json')
for job,count in jobs.items():
    validated = {}
    for arm in sql_modes if count is None else modes:
        values = times[job,arm]
        target = times[job,'planned']
        assert len(values) == len(target) == 20
        ratios = [a/b for a,b in zip(target,values)]
        ratio = median(ratios)
        wins = sum(x < 1 for x in ratios)
        tail = sorted(target)[18]/sorted(values)[18]
        validated[arm] = ratio <= .9 and wins >= 17 and tail <= 1.05
        c = report[job]['comparisons'][arm]
        assert c == {'ms':median(values),'ratio':ratio,'wins':wins,'tail':tail,'pass':validated[arm]}
    pilot = decisions[job] == 'workload' and all(validated[k] for k in ['original','off' if count is None else 'js','adaptive'])
    assert report[job]['decision'] == ('pilot-only' if pilot else 'retain-typescript')
print(json.dumps(dict(inventories=inventories,timed=600,warmup=30,rollback=6,files=files,
                      bypassed=bypassed,usage=usage,decisions={j:r['decision'] for j,r in report.items()}),indent=2))
