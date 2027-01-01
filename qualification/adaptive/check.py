"""Audit raw SQL files, calibration decisions and upstream tests without invoking JS."""
import hashlib
import re
import math
import json
from pathlib import Path
from statistics import median
import sys
import tarfile

root = Path(sys.argv[1])
archive = Path(sys.argv[2])
revision = 'ccbe8345ce1316cf3fb03ae6c76e1a9bdbabddc9'
if not __debug__:
    raise RuntimeError("Run without -O")
sha = lambda data: hashlib.sha256(data).hexdigest()
digest = lambda f: sha((root / f).read_bytes())
load = lambda f: json.loads((root / f).read_bytes())
encode = lambda obj: json.dumps(obj, separators=(',', ':')).encode()
assert sha(archive.read_bytes()) == '3c381d4bc6fb2b48e224112dd2d5703596e89107abe2ecb257732424f34b8877'
with tarfile.open(archive) as tar:
    files = {}
    for item in tar:
        if item.isfile():
            assert item.name.startswith('sql-formatter-' + revision + '/')
            files[item.name.split('/', 1)[1]] = sha(tar.extractfile(item).read())
assert files['src/utils.ts'] == load('sql/candidate.json')['before']
if (root / 'app').exists():
    for path, expected in files.items():
        assert digest('app/' + path) == expected, path
        assert digest('original/' + path) == expected, path
    for app in ['original', 'app']:
        assert digest(app + '/dist/cjs/utils.js') == load('sql/verified.json')['compiled']
else:
    assert load('restored-files.json') == files

titles = None
for stage in ['base', 'lazy', 'adaptive', 'restored']:
    report = load(stage + '.json')
    assert report['success'] and report['numPassedTests'] == 5922
    assert report['numPendingTests'] == 1 and report['numPassedTestSuites'] == 27
    assert report['snapshot']['matched'] == 63
    cases = sorted((suite['name'].split('/test/')[-1], t['fullName'], t['status'])
                   for suite in report['testResults'] for t in suite['assertionResults'])
    assert all('test/' + name in files for name, _, _ in cases)
    assert len(cases) == 5923 and (titles is None or titles == cases)
    titles = cases
for name, count in [('equalizeWhitespace', 38980), ('isMultiline', 2373)]:
    direct, auto = load('lazy.jsonl')[name], load('adaptive.jsonl')[name]
    assert direct['native'] == direct['calls'] == auto['small'] == count
    assert direct['loads'] == 1 and auto['loads'] == auto['calls'] == 0

study = load('study/protocol.json')
assert study['blocks'] == 20 and study['modes'] == ['original', 'off', 'lazy', 'adaptive']
jobs = ['short', 'report', 'unicode', 'gap']
for job in jobs:
    assert digest('study/' + job + '.input') == study['inputs'][job]
def verify_pair(row, kind):
    seed = row['pair'] + 1 + (1000 if row['phase'] == 'holdout' else 0)

    def word(count):
        nonlocal seed
        result = ''
        for _ in range(count):
            seed = (1664525 * seed + 1013904223) % 2**32
            result += chr(65 + (seed >> 16) % 26)
        return result

    def distance(query, target):
        # Only uppercase ASCII occurs here. Substitution costs three.
        previous = list(range(len(query) + 1))
        for i, letter in enumerate(target):
            current = [i + 1]
            for j, other in enumerate(query):
                current.append(min(previous[j + 1] + 1, current[j] + 1,
                                   previous[j] + 3 * (letter != other)))
            previous = current
        return previous[-1]

    size = row['size']
    if kind == 'distance':
        n = math.isqrt(size // 64)
        names, query = [word(n) for _ in range(64)], word(n)
        args = [names, query]
        output = [[x, distance(query, x)] for x in names]
    else:
        if row['phase'] == 'holdout' and row['pair'] < 2:
            text = word(5) + ' ' * (size - 7) + word(2)
        else:
            token = word(5) + ('  ' if row['phase'] == 'train' else '\t ') + word(3) + ' '
            text = (token * (size // len(token) + 1))[:size - 1] + ('\n' if row['pair'] % 2 else ' ')
        args = [text]
        output = re.sub(r'\s+', ' ', text) if kind == 'text' else '\n' in text
    assert sha(encode(args)) == row['input']
    assert sha(encode(output)) == row['controlHash'] == row['nativeHash']


thresholds = {}
for label in ['sql', 'distance']:
    profile = load(label + '-profile.json')
    assert digest(label + '-profile.json') == load(label + '-pin.json')['profile']
    if label == 'sql':
        assert digest(label + '-profile.json') == study['profile']
    assert profile['candidate'] == digest(label + '/candidate.json')
    assert profile['verified'] == digest(label + '/verified.json')
    assert profile['power'] == study['source'] and profile['host'] == study['machine']
    assert [x['name'] for x in profile['entries']] == [m['name'] for m in load(label + '/candidate.json')['models']]
    for entry in profile['entries']:
        sizes = ([64 * n * n for n in [16, 48, 96, 160, 224, 256]]
                 if label == 'distance' else [32, 1024, 16384, 131072, 524288, 1048576])
        rows = entry['rows']
        assert len(rows) == len({r['input'] for r in rows}) == 72
        passed = {}
        for phase in ['train', 'holdout']:
            passed[phase] = []
            for size in sizes:
                group = [r for r in rows if r['phase'] == phase and r['size'] == size]
                assert [r['pair'] for r in group] == list(range(6))
                ratios = []
                for i, r in enumerate(group):
                    verify_pair(r,entry['kind'])
                    assert r['controlHash'] == r['nativeHash'] and r['calls'] == 1
                    assert r['first'] == ['control', 'native'][i % 2]
                    assert min(r['native'], r['control']) > 0
                    ratios.append(r['native'] / r['control'])
                passed[phase].append(median(ratios) <= .90 and max(ratios) <= 1.15
                                     and sum(x < 1 for x in ratios) >= 5)
        selected = next((i for i in range(5) if all(passed['train'][i:])), None)
        proposed = sizes[selected] if selected is not None else None
        active = proposed if selected is not None and all(passed['holdout'][selected:]) else None
        assert entry['rule']['proposed'] == proposed and entry['rule']['threshold'] == active
        thresholds[entry['name']] = active

results = load('study/results.json')
rollback = load('study/rollback.json')
assert len(results['records']) == 336 and len(rollback['records']) == 4
assert rollback['expected'] == results['expected']
times = {}
for i, r in enumerate(results['records'] + rollback['records']):
    mode, job = r['mode'], r['job']
    if i < 336:
        cycle, offset = divmod(i, 16)
        j, k = divmod(offset, 4)
        assert r['block'] == cycle - 1 and job == jobs[(j + cycle) % 4]
        assert mode == study['modes'][([0, 1, 3, 2][k] + cycle + jobs.index(job)) % 4]
        assert r['index'] == str(i)
    else:
        assert mode == 'restored' and job == jobs[i - 336] and r['index'] == 'rollback-' + str(i - 336)
    f = 'study/' + r['index']
    assert digest(f + '.sql') == results['expected'][job] == r['sha']
    if mode in ('adaptive', 'lazy'):
        trace = load(f + '.trace')
        assert trace == r['stats']
        for state in trace.values():
            assert state['mode'] == mode and not state['unavailable'] and not state['disabled']
            assert state['calls'] == state['native']
            if mode == 'adaptive':
                assert state['loads'] == state['calls'] == 0
        if mode == 'lazy':
            assert trace['equalizeWhitespace']['calls'] > 0
    else:
        assert r['stats'] is None
    if r['block'] >= 0:
        assert r['ns'] > 0
        times.setdefault((job, mode), []).append(r['ns'])

report = {}
for job in jobs:
    summary = {}
    for mode in study['modes']:
        values = times[job, mode]
        assert len(values) == 20
        summary[mode] = {'medianMs': median(values) / 1e6}
        if mode in ('lazy', 'adaptive'):
            ok = True
            for control in ['original', 'off']:
                pairs = [x / y for x, y in zip(values, times[job, control], strict=True)]
                wins = sum(x < 1 for x in pairs)
                summary[mode][control] = {'ratio': median(pairs), 'wins': wins}
                ok &= median(pairs) <= .90 and wins >= 16
            summary[mode]['qualified'] = ok
    report[job] = summary
print(json.dumps(dict(upstreamFiles=len(files), titles=sha(encode(titles)),
                      persisted=340, thresholds=thresholds, jobs=report), indent=2))
