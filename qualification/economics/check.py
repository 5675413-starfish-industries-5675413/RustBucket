"""Independent replay for the G6.16 rehearsal, after the G6.15 artifact checks."""
import hashlib
import json
import math
import re
import sqlite3
import sys
from datetime import datetime
from pathlib import Path

if not __debug__:
    raise ValueError("Run without -O")

root = Path(sys.argv[1])
cost_file = Path(sys.argv[2])


def load(path):
    return json.loads(path.read_bytes())


def sha(data):
    return hashlib.sha256(data).hexdigest()


def digest(x):
    return sha(json.dumps(x, separators=(',', ':'), ensure_ascii=False).encode())


def close(x, y):
    assert math.isclose(x, y, rel_tol=1e-12, abs_tol=1e-15), (x, y)


def persisted(folder, run):
    out = folder / (run["id"] + str(run["i"]) + ".out")
    receipt = run["result"]
    if run["id"] == "mysql":
        assert sha(out.read_bytes()) == receipt["persisted"]
        return 1
    assert digest(load(Path(str(out) + ".logs"))) == receipt["diagnostics"]
    stamps = []

    def normalize(m):
        t = datetime.fromisoformat(m[1].decode().replace('Z', '+00:00'))
        stamps.append(round(t.timestamp() * 1000))
        return b'<lastmod>TIME</lastmod>'

    files = []
    for path in out.rglob('*'):
        if path.is_file():
            data = path.read_bytes()
            if path.name == 'sitemap.xml':
                data = re.sub(b'<lastmod>([^<]+)</lastmod>', normalize, data)
            files.append([str(path.relative_to(out)), sha(data)])
    assert len(files) == receipt['files'] and len(stamps) == receipt['pages']
    assert all(run['start'] <= t <= run['end'] for t in stamps)
    assert digest(sorted(files)) == receipt["persisted"]
    return len(files)


def savings(job, mode, reference):
    lower = []
    for phase, n in [('train', 10), ('validate', 20)]:
        pairs = [{} for _ in range(n)]
        for row in job[phase]:
            i = row['slot']['block']
            if i >= 0:
                pairs[i][row['slot']['mode']] = row['ns']
        differences = sorted(p[reference] - p[mode] for p in pairs)
        lower.append(differences[math.ceil(n/4)-1])
    return min(lower)


policy = load(cost_file)
assert policy['schema'] == 'rustbucket/costs-v1'
assert not policy['outputsReviewed'] and not policy['representative']
summary = {}
for name in ['typedoc', 'sql']:
    folder = root / ('usage-' + name)
    manifest = load(folder / 'summary.json')
    receipt = root / name / 'evidence.json'
    capture = folder / 'session/capture.json'
    report = folder / 'economics.json'
    for key, path in [('capture',capture),('receipt',receipt),('economics',report),('costs',cost_file)]:
        assert manifest[key] == sha(path.read_bytes()), key
    data, measured, decision = map(load, [receipt,capture,report])
    assert manifest['receipt'] == load(root/(name+'.json'))['pin']
    assert decision['receipt'] == measured['receipt'] == manifest['receipt']
    assert manifest['capture'] == decision['summaryPin']
    assert manifest['costs'] == decision['costPin']
    assert measured['session'] == manifest['session']
    assert measured['host'] == digest(data['machine'])
    assert measured['kind'] == decision['kind'] == 'rehearsal'
    assert 0 < measured['durationMs'] < 7*86400000
    assert measured['ended'] <= decision['asOf']
    assert decision['days'] == policy['days']
    if (folder/'session/counts.sqlite').exists():
        assert sha((folder/'session/session.json').read_bytes()) == measured['session']
        db = sqlite3.connect((folder/'session/counts.sqlite').as_uri()+'?mode=ro', uri=True)
        assert db.execute('select * from state').fetchall() == [(manifest['session'],1)]
        assert db.execute('select * from counts order by rowid').fetchall() == [
            (c['job'],0,c['ok'],0,c['totalMs']) for c in measured['counts']]
        db.close()

    ctrl = data['controls']
    assert ctrl['schema'] == 'rustbucket/controls-v1'
    assert ctrl['target'] is None and not ctrl['dedicated']
    assert len(ctrl['calibration']) == 12*len(data['exports'])+1
    samples = [ctrl['start'], *ctrl['calibration'], ctrl['end']]
    time_ns = 0
    for job in data['jobs']:
        rows = job['train'] + job['validate'] + [job['rollback']]
        if job['observation']:
            rows.append(job['observation'])
        for row in rows:
            samples.extend([row['before'],row['after']])
            time_ns += row['ns']
    assert ctrl['elapsedNs'] >= time_ns
    assert data['machine'][:2] == ['darwin','arm64']
    for s in samples:
        assert s['target'] == digest([data['machine'],s['parallel']]) == ctrl['start']['target']
        assert s['power'] == data['power']
        assert s['temperatureC'] is None and not s['performance']
    count = 0
    details = {}
    for j, obs, result in zip(data['jobs'], measured['counts'], decision['jobs'], strict=True):
        job = j['spec']['id']
        assert job == obs['job'] == result['job']
        assert result['candidate'] == j['decision']['selected']
        assert result['selected'] == 'original'
        assert result['projected'] is None and result['perDay'] is None
        runs = [v for v in manifest['runs'] if v['id'] == job]
        assert len(runs) == obs['ok'] == dict(includes=2,repair=1,mysql=3)[job]
        assert obs['failed'] == 0
        assert result['observed'] == dict(ok=len(runs),failed=0,windowMs=measured['durationMs'],meanMs=obs['totalMs']/len(runs))
        for i,run in enumerate(runs):
            assert i == run['i'] and run['result'] == j['validate'][0]['result']
            count += persisted(folder,run)
        reasons = ['rehearsal','short-window','coverage-unconfirmed','outputs-unreviewed','uncontrolled','sparse']
        if result['candidate']=='original':
            reasons.append('no-qualified-change')
        assert reasons == result['blockers']
        assert result['qualificationNs'] == ctrl['elapsedNs']
        assert not result['estimatedQualificationFloor']
        q = ctrl['elapsedNs'] / 3.6e12 * policy['computeUsdPerHour']
        def cost(mode):
            c = policy['js' if mode == 'js' else 'native']
            labor = policy['engineeringUsdPerHour']
            initial = sum(c[k] for k in ['implementationHours','rolloutHours','reviewHours'])*labor
            recurring = policy['days']/30*(c['monthlyUsd']+c['maintenanceHoursPerMonth']*labor)
            return dict(qualificationUsd=q,engineeringUsd=initial,maintenanceUsd=recurring,
                        oneTimeUsd=c['oneTimeUsd'],totalUsd=q+initial+recurring+c['oneTimeUsd'])
        assert set(result['options']) == set(j['spec']['modes'])-{'off','original'}
        details[job] = {}
        for mode,opt in result['options'].items():
            assert opt['eligible'] == all(j[x]['evidence']['costs'][mode]['eligible'] for x in ['lock','decision'])
            for k,v in cost(mode).items():
                close(v,opt['cost'][k])
            payback = {}
            for key,base in [('vsOriginal','original'),('vsJs','js')]:
                if base=='js' and ('js' not in result['options'] or mode=='js'):
                    assert opt[key] is None
                    continue
                ns = savings(j,mode,base)
                extra = cost(mode)['totalUsd']-(cost(base)['totalUsd'] if base=='js' else 0)
                unit = ns/3.6e12*policy['computeUsdPerHour']*policy['realizableFraction']
                expected = math.ceil(max(0,extra)/unit) if unit>0 else None
                e = opt[key]
                assert e['savedNs'] == ns and e['breakEvenRuns'] == expected
                close(e['extraCostUsd'],extra)
                close(e['unitUsd'],unit)
                assert e['grossUsd'] is None and e['netUsd'] is None
                payback[base] = expected
            details[job][mode] = payback
    summary[name] = dict(controlSamples=len(samples), captured=len(manifest['runs']),
                         files=count, breakEven=details)
print(json.dumps(summary,indent=2))
