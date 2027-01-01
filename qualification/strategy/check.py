"""Verify the G6.15 qualification receipts against actual artifacts, without Node."""
import hashlib
import json
import math
from datetime import datetime
from statistics import median
from pathlib import Path
import re
import sys
import tarfile

if not __debug__:
    raise ValueError("Use Python without -O")
root = Path(sys.argv[1])
archives = Path(sys.argv[2])
sha = lambda b: hashlib.sha256(b).hexdigest()
load = lambda f: json.loads(f.read_bytes())
compact = lambda x: json.dumps(x, separators=(',', ':'), ensure_ascii=False).encode()
digest = lambda data: sha(compact(data))
packed = (root/'objects').is_dir()
summary = {}
for name, app, base, archive, expected in [
    ('typedoc','app','base','typedoc','80e7806164ff700a149ad910332abd64e7d40d242d8e803e63586079863480f4'),
    ('sql','sqlapp','sqlbase','sql','3c381d4bc6fb2b48e224112dd2d5703596e89107abe2ecb257732424f34b8877')
]:
    doc = name == 'typedoc'
    pin = load(root/(name+'.json'))
    folder = root/name
    report = load(folder/'evidence.json')
    assert sha((folder/'evidence.json').read_bytes()) == pin['pin']
    assert report['restored'] and report['schema'] == 'rustbucket/workflow-v1'
    assert report['protocol'] == dict(schema='rustbucket/selection-v1',train=10,validate=20,ratio=.9,tail=1.05,wins=dict(train=9,validate=17))
    for field, path in [('candidate','bundle/candidate.json'),('verified','bundle/verified.json'),('profile','profile.json')]:
        assert sha((folder/path).read_bytes()) == report[field]
    profile = load(folder/'profile.json')
    for key in ['candidate','verified','power']:
        assert profile[key] == report[key]
    assert profile['host'] == report['machine']
    for entry in profile['entries']:
        assert len(entry['rows']) == 72
        for row in entry['rows']:
            assert row['controlHash'] == row['nativeHash'] and row['calls'] == 1
    tests = report['tests']
    assert tests['original'] == tests['patched'] == tests['restored']
    assert tests['original']['passed'] == (1059 if doc else 5922)
    assert tests['original']['failed'] == 0
    if not doc:
        assert tests['original']['snapshots'] == 63
    for stage, receipt in tests.items():
        suite_report = load(folder/(stage+'-suite.json'))
        if doc:
            titles = [[t if packed else t['fullTitle'] for t in suite_report[k]]
                      for k in ['passes','pending','failures']]
            assert [len(group) for group in titles] == [1059,4,0]
            title_hash = digest([sorted(group) for group in titles[:2]])
        else:
            titles = suite_report if packed else [
                [s['name'].split('/test/')[-1],t['fullName'],t['status']]
                for s in suite_report['testResults'] for t in s['assertionResults']]
            assert len(titles) == 5923 and sum(t[2]=='passed' for t in titles) == 5922
            title_hash = digest(sorted(titles, key=lambda t: ','.join(t).encode('utf-16be')))
        assert receipt['titles'] == title_hash
    archive_file = archives/(archive+'.tgz')
    assert sha(archive_file.read_bytes()) == expected
    files = {}
    with tarfile.open(archive_file) as tar:
        for entry in tar:
            path = entry.name.partition('/')[2]
            if entry.isfile() and (not doc or path.startswith('src/')):
                files[path] = sha(tar.extractfile(entry).read())
                if not packed:
                    assert sha((root/app/path).read_bytes()) == sha((root/base/path).read_bytes()) == files[path]
    assert len(files) == (693 if doc else 219)
    if packed:
        assert files == load(folder/'inventory.json')
    verified = load(folder/'bundle/verified.json')
    if not packed:
        assert sha((root/app/verified['module']).read_bytes()) == verified['compiled']
    candidate = load(folder/'bundle/candidate.json')
    assert files[candidate['file']] == candidate['before']
    results = dict(sourceFiles=len(files), outputs=0, timed=0, warmups=0, observations=0, rollback=0, jobs={})
    summary[name] = results
    trees = load(folder/'trees.json') if packed else {}
    suite = [json.loads(s) for s in (folder/'tests.jsonl').read_text().splitlines()]
    results['suiteCalls'] = {k:sum(r[k]['native'] for r in suite) for k in report['exports']}
    assert all(results['suiteCalls'].values())
    def verify_row(r):
        slot = r['slot']
        phase, mode, block = [slot[k] for k in ['phase','mode','block']]
        prefix = f"{job}-{phase}-{block}-{mode}"
        assert load(folder/(prefix+'.json')) == r
        assert r['ns'] > 0 and r['start'] <= r['end'] and report['power'] == r['power']
        assert r['runtime'] == (('auto' if job == 'repair' else 'lazy') if mode=='fixed' else mode)
        trace = folder/(prefix+'.jsonl')
        logs = [json.loads(s) for s in trace.read_text().splitlines()] if trace.exists() else []
        assert logs == r['trace']
        assert len(logs) == (0 if mode in ['original','off','rollback'] else (2 if doc else 1))
        for field in ['native','js','loads']:
            assert sum(v[field] for rec in logs for v in rec.values()) == r[field]
        for rec in logs:
            for v in rec.values():
                assert v['mode'] == r['runtime'] and not v['unavailable'] and not v['disabled']
        if logs and job == 'repair':
            assert r['native'] + r['js'] == 40 * 301
        if mode == 'fixed':
            assert r['native'] > 0
        out = prefix+'.out'
        obs = r['result']
        if doc:
            raw = load(folder/(out+'.logs'))
            assert digest(raw) == obs['diagnostics']
            assert raw[1].count('anchor does not exist') == (40 if job=='repair' else 0)
            stamps = []
            def subst(match):
                stamps.append(round(datetime.fromisoformat(match[1].decode().replace('Z','+00:00')).timestamp()*1000))
                return b'<lastmod>TIME</lastmod>'
            if packed:
                items = [(k,(root/'objects'/v).read_bytes()) for k,v in trees[out].items()]
                assert all(sha(b)==trees[out][k] for k,b in items)
            else:
                items = [(str(p.relative_to(folder/out)),p.read_bytes()) for p in (folder/out).rglob('*') if p.is_file()]
            calculated = []
            for k,data in items:
                if k == 'sitemap.xml':
                    data = re.sub(rb'<lastmod>([^<]+)</lastmod>',subst,data)
                calculated.append([k,sha(data)])
            assert len(stamps) == sum(k.endswith('.html') for k,_ in items) == obs['pages']
            assert all(r['start'] <= t <= r['end'] for t in stamps)
            assert len(items) == obs['files'] and digest(sorted(calculated)) == obs['persisted']
        else:
            assert sha((folder/out).read_bytes()) == obs['persisted'] and obs['diagnostics']==digest(['',''])
        assert digest(obs) == r['output']
        results['outputs'] += obs['files']
        results['timed' if block>=0 else {-1:'warmups',-2:'observations',-3:'rollback'}[block]] += 1

    assert [j['spec']['id'] for j in report['jobs']] == (['includes','repair'] if doc else ['mysql'])
    for j in report['jobs']:
        spec = j['spec']
        job = spec['id']
        assert load(folder/(job+'.lock.json')) == {'spec':spec,'lock':j['lock']}
        assert spec['horizon']==1000 and spec['setupNs']>0
        modes = spec['modes']
        assert modes == (['original','js','fixed','adaptive','workload'] if job=='repair' else ['original','off','fixed','adaptive'])
        assert spec['inputs']['train'] != spec['inputs']['validate']
        for i,phase in enumerate(['train','validate']):
            if doc:
                d = folder/(job+str(i))
                names = ['includeTagMultipleRegions.ts' if i else 'includeTagDedent.ts'] if job=='includes' else ['main.ts','reference.md']
                if job=='includes':
                    assert sha((d/names[0]).read_bytes()) == files['src/test/converter2/behavior/includeTag/'+names[0]]
                else:
                    md = (d/'reference.md').read_text()
                    titles = set(re.findall('^## (.+)$',md,re.M))
                    assert len(titles)==300 and md.count('-missing)')==40
                    if i==0:
                        training=titles
                    else:
                        assert not training.intersection(titles)
                fixture = digest({n:sha((d/n).read_bytes()) for n in names+['tsconfig.json']})
            else:
                fixture = sha((folder/('mysql'+str(i)+'.sql')).read_bytes())
            assert spec['inputs'][phase] == fixture
            size = [10,20][i]
            rows = j[phase]
            assert len(rows) == (size+1)*len(modes)
            for pos,r in enumerate(rows):
                block = pos//len(modes)-1
                n = max(0,block)
                group = [modes[(k+n)%len(modes)] for k in [0,1,4,2,3] if k<len(modes)]
                if n//len(modes)%2:
                    group.reverse()
                assert r['slot'] == dict(block=block,phase=phase,mode=group[pos%len(modes)])
                verify_row(r)
                assert rows[0]['output']==r['output']
            times = {k:[r['ns'] for r in rows if r['slot']['mode']==k and r['slot']['block']>=0] for k in modes}
            prices = {}
            def tail(v):
                return sorted(v)[math.ceil(.95*len(v))-1]
            for mode,v in times.items():
                native = mode not in ['original','off','js']
                compared = {}
                for k in ['original']+([modes[1]] if native else []):
                    ratios = [a/b for a,b in zip(v,times[k],strict=True)]
                    wins = sum(x<1 for x in ratios)
                    t = tail(v)/tail(times[k])
                    compared[k] = {'ratio':median(ratios),'wins':wins,'tail':t,'pass':median(ratios)<=.9 and wins>=[9,17][i] and t<=1.05}
                proven = all(r['native' if native else 'js']>0 for r in rows if r['slot']['mode']==mode)
                save = median(times['original'])-median(v)
                cost = math.ceil(spec['setupNs']/save) if save>0 else None
                ok = mode not in ['original','off'] and proven and all(c['pass'] for c in compared.values()) and cost is not None and cost<=1000
                prices[mode]=dict(medianNs=median(v),p95Ns=tail(v),payback=cost,compared=compared,proven=proven,eligible=ok)
            ranking = sorted([m for m in modes if prices[m]['eligible']],key=lambda m:prices[m]['medianNs'])
            expected_result = dict(output=rows[0]['output'],costs=prices,ranking=ranking)
            assert expected_result == (j['lock'] if not i else j['decision'])['evidence']
            if not i:
                winner = ranking[0] if ranking else 'original'
                assert j['lock']['candidate']==winner
        selected = winner if winner in ranking else 'original'
        assert selected == j['decision']['selected'] and winner==j['decision']['candidate']
        launch = load(folder/(job+'.launch.json'))
        assert launch['selected'] == selected and launch['input'] == spec['inputs']['validate']
        assert all(launch[k] == report[k] for k in ('candidate','verified','profile'))
        assert launch['patched'] == (selected != 'original')
        opts = launch['options']
        if selected == 'original':
            assert not opts
        else:
            assert opts['RB_BATCH_MODE'] == j['routes'].get(selected, selected)
            for key in ('candidate','verified','profile'):
                assert opts['RB_'+key.upper()+'_PIN'] == report[key]
            assert opts['NODE_OPTIONS'].endswith('/bundle/route.mjs')
            assert opts['RB_PROFILE_FILE'].endswith('/profile.json')
        verify_row(j['rollback'])
        assert j['rollback']['output'] == j['validate'][0]['output']
        if j['observation']:
            verify_row(j['observation'])
            assert j['observation']['output'] == j['train'][0]['output']
        results['jobs'][job] = dict(training=winner,selected=selected,breakEven=prices[selected]['payback'])
print(json.dumps(summary,indent=2))
