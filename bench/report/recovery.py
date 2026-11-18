"""Classify a predeclared recovery tail only after raw/data validity passes."""
import importlib.util
import csv
import json
import sys
from pathlib import Path

spec = importlib.util.spec_from_file_location('summaries', Path(__file__).with_name('summarize.py'))
summaries = importlib.util.module_from_spec(spec); spec.loader.exec_module(summaries)


def assess(records, profile):
    measured = [r for r in records if r['phase']=='measure']
    size = profile['recoveryBinSeconds']
    tail = profile['measureSeconds']-profile['recoveryTailSeconds']
    def p95(values):
        values=sorted(values)
        if not values: return None
        at=(len(values)-1)*.95; lo=int(at)
        return values[lo]+(values[min(lo+1,len(values)-1)]-values[lo])*(at-lo)
    bins=[]
    for start in range(0, profile['measureSeconds'], size):
        rows=[r for r in measured if start*1000<=r['scenarioOffsetMs']<(start+size)*1000]
        post=p95([r['durationMs'] for r in rows if r['method']=='POST' and r['status']==201])
        get=p95([r['durationMs'] for r in rows if r['method']=='GET' and r['status']==200])
        failed=sum(r['status']!=(201 if r['method']=='POST' else 200) for r in rows)
        bins.append({'startSeconds':start,'requests':len(rows),'failed':failed,
                     'rejected':sum(r['status']==429 for r in rows),'postP95Ms':post,'getP95Ms':get,
                     'tailPass':start>=tail and len(rows)>=profile['rate']*size-1 and failed==0 and
                     post is not None and get is not None and post<profile['recoveryPostP95Ms'] and get<profile['recoveryGetP95Ms']})
    observed=any(r['status']==429 and r['scenarioOffsetMs']<tail*1000 for r in measured)
    tail_bins=[b for b in bins if b['startSeconds']>=tail]
    recovered=None
    for i, b in enumerate(tail_bins):
        if len(tail_bins[i:])*size>=profile['recoverySustainSeconds'] and all(x['tailPass'] for x in tail_bins[i:]):
            recovered=b['startSeconds']-tail;break
    return {'overloadObserved':observed,'status':('recovered' if recovered is not None else 'not-recovered') if observed else 'overload-not-observed',
            'sustainedRecoverySeconds':recovered if observed else None,'resolutionSeconds':size,'bins':bins}


def review(directory):
    directory=Path(directory)
    verified=summaries.review(directory)
    if verified['status']!='valid':
        return {'status':'invalid-measurement','reasons':verified['reasons']}
    manifest=json.loads((directory/'manifest.json').read_text())
    records=[json.loads(line) for line in (directory/'measure-requests.ndjson').read_text().splitlines()]
    records=[r for r in records if r.get('kind')!='schedulerBoundary']
    result=assess(records,manifest['profile'])
    with (directory/'process-samples.csv').open() as f:
        samples=[x for x in csv.DictReader(f) if x['phase']=='measure' and x['role']=='generator']
    windows=[]; end=0
    for i, start in enumerate(samples):
        end=max(end,i+1)
        while end<len(samples) and float(samples[end]['monotonic'])-float(start['monotonic'])<5:end+=1
        if end==len(samples):break
        elapsed=float(samples[end]['monotonic'])-float(start['monotonic'])
        windows.append(sum(float(samples[end][k])-float(start[k]) for k in ['userSeconds','systemSeconds'])/elapsed)
    result['max5sGeneratorCores']=max(windows) if windows else None
    if not windows or max(windows)>=.8:
        result['status']='measurement-headroom-insufficient'
        result['sustainedRecoverySeconds']=None
    return {'runId':manifest['runId'],'scope':manifest['scope'],'manifestSha256':verified['manifestSha256'],
            'databaseVerification':verified['databaseVerification'],**result}


if __name__=='__main__':
    if len(sys.argv)!=2: raise SystemExit('Usage: recovery.py results/raw/RUN')
    print(json.dumps(review(sys.argv[1]),indent=2))
