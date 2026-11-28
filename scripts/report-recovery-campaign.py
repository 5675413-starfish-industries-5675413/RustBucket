"""Review a complete guarded recovery campaign and render per-trial timelines."""
import argparse
import csv
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import statistics

ROOT = Path(__file__).resolve().parents[1]

def module(name, path):
    spec = importlib.util.spec_from_file_location(name, ROOT/path)
    value = importlib.util.module_from_spec(spec); spec.loader.exec_module(value)
    return value

replicated = module('replicated', 'scripts/report-replicated-pairs.py')
recovery = module('recovery', 'bench/report/recovery.py')
r = replicated.r


def select(controller):
    manifest = json.loads((controller/'manifest.json').read_text())
    if manifest['status'] != 'collection-complete-pending-independent-review':
        raise ValueError('A stopped/incomplete campaign cannot enter complete recovery analysis')
    count = manifest['plan']['repetitions']
    if count != 5 or len(manifest['runs']) != 2*count or len(manifest['recoveryPairs']) != count:
        raise ValueError('Missing independent recovery trials or pair reviews')
    paths = []; manifests = []; seen = set()
    for index in range(count):
        rows = manifest['runs'][2*index:2*index+2]
        order = ['typescript', 'rust'] if index % 2 == 0 else ['rust', 'typescript']
        if [x['variant'] for x in rows] != order:
            raise ValueError('Interleaved order differs from the frozen plan')
        selected = {}; data = {}
        for row in rows:
            run_id = row['runId']
            if not run_id or not all(x.isascii() and (x.isalnum() or x in '-_') for x in run_id) or run_id in seen:
                raise ValueError('Unsafe or repeated run identity')
            seen.add(run_id); directory = controller.parent/run_id
            if row['status'] != 'valid' or row['exitCode'] != 0:
                raise ValueError('Invalid measurement must not enter complete analysis')
            if r.digest(directory/'manifest.json') != row['manifestSha256']:
                raise ValueError('Controller reference differs from run manifest')
            selected[row['variant']] = directory
            data[row['variant']] = json.loads((directory/'manifest.json').read_text())
        paths.append([selected['typescript'], selected['rust']])
        manifests.append([data['typescript'], data['rust']])
    common = replicated.validate_trials(manifests)
    return manifest, paths, manifests, common


def timeline(directory, manifest, assessment, variant, pair):
    records = [json.loads(line) for line in (directory/'measure-requests.ndjson').read_text().splitlines()]
    records = [x for x in records if x.get('kind') != 'schedulerBoundary']
    starts = {x['startMs']-x['scenarioOffsetMs'] for x in records}
    if len(starts) != 1:
        raise ValueError('Inconsistent scenario time origin')
    scenario_start = starts.pop()/1000
    with (directory/'process-samples.csv').open() as f:
        samples = [x for x in csv.DictReader(f) if x['phase']=='measure' and x['role']=='service']
    profile = manifest['profile']; size = profile['recoveryBinSeconds']; rows = []
    for b in assessment['bins']:
        start = b['startSeconds']; end = start+size
        selected = [x for x in records if start*1000 <= x['scenarioOffsetMs'] < end*1000]
        rss = [float(x['rssBytes'])/2**20 for x in samples
               if start <= float(x['wallTimeSeconds'])-scenario_start < end]
        if not rss:
            raise ValueError('Missing service samples in recovery bin')
        accepted = sum(x['accepted'] for x in selected if x['method']=='POST' and x['status']==201)
        rows.append({'runId': manifest['runId'], 'variant': variant, 'pair': pair,
                     'startSeconds': start, 'requests': len(selected), 'startedRequestsPerSecond':len(selected)/size,
                     'committedEventsPerSecond':accepted/size, 'rejectionsPerSecond':b['rejected']/size,
                     'failedRequests':b['failed'], 'medianRssMiB':statistics.median(rss),
                     'peakRssMiB':max(rss), 'postP95Ms':b['postP95Ms'], 'getP95Ms':b['getP95Ms'],
                     'tailPass':b['tailPass']})
    outside = sum(not 0 <= x['scenarioOffsetMs'] < profile['measureSeconds']*1000 for x in records)
    return rows, outside


def render(report, output):
    os.environ.setdefault('MPLCONFIGDIR', str(ROOT/'work/matplotlib'))
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    fig, axes = plt.subplots(2, 3, figsize=(14,9), layout='constrained')
    metrics = [('startedRequestsPerSecond','Observed request arrivals','requests/s'),
               ('committedEventsPerSecond','Successful committed events','events/s'),
               ('rejectionsPerSecond','HTTP 429 rejections','requests/s'),
               ('medianRssMiB','Median sampled process RSS','MiB'),
               ('postP95Ms','Successful POST p95','ms'),
               ('getP95Ms','Successful GET p95','ms')]
    rows = report['timeline']; size = report['profile']['recoveryBinSeconds']
    for ax,(key,title,unit) in zip(axes.flat, metrics):
        for variant,color in [('A','#326c9c'),('B','#ac552d')]:
            selected = [x for x in rows if x['variant']==variant]
            xs = sorted({x['startSeconds'] for x in selected})
            for run_id in sorted({x['runId'] for x in selected}):
                trial = [x for x in selected if x['runId']==run_id]
                ax.plot([x['startSeconds']+size/2 for x in trial],
                        [x[key] for x in trial], color=color, alpha=.3, linewidth=.8)
            med = [statistics.median(x[key] for x in selected if x['startSeconds']==t and x[key] is not None)
                   if any(x['startSeconds']==t and x[key] is not None for x in selected) else None for t in xs]
            ax.plot([x+size/2 for x in xs], med, color=color, linewidth=2,
                    label='TypeScript A' if variant=='A' else 'Rust B')
        ax.axvline(90,color='#555555',linestyle=':',linewidth=1)
        ax.set(title=title,xlabel='Seconds from k6 scenario start',ylabel=unit,xlim=(0,120),xticks=range(0,121,30),ylim=(0,None))
        ax.spines[['top','right']].set_visible(False)
    p=report['profile']; xs=[0]; ys=[p['rate']]; elapsed=0
    for stage in p['stages'][:5]:
        elapsed += int(stage['duration'].removesuffix('s')); xs.append(elapsed);ys.append(stage['target'])
    axes[0,0].plot(xs,ys,color='black',linestyle='--',linewidth=1,label='Configured arrivals')
    axes[0,0].legend(fontsize=8)
    fig.suptitle('Exploratory macOS ARM64 · guarded recovery v2 · five independent A/B pairs\n'
                 'Thin lines: trials; thick lines: per-bin medians; dotted line: recovery tail starts',fontsize=13)
    boundary=sum(x['requestsOutsideTimelineWindow'] for x in report['trials'])
    dates=sorted({x['startedUtc'][:10] for x in report['trials']})
    host=report['environment']['hostIdSha256'][:8]
    builds=report['verifiedPairs'][0]
    provenance=f"Host {host} · UTC {', '.join(dates)} · A {builds['A']['gitSha'][:7]} / B {builds['B']['gitSha'][:7]}"
    fig.supxlabel(f'5-second bins; {boundary} endpoint/outside-window requests retained in full-run summaries, excluded from bins.\n'
                  'Native SQLite compile flags differ; thermals/load uncontrolled; no pure-language or statistical-significance claim.\n'+provenance,fontsize=9)
    for ext in ['png','svg']:fig.savefig(output/('recovery-timeline.'+ext),dpi=160)
    plt.close(fig)
    return matplotlib.__version__


def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--controller',type=Path,required=True)
    parser.add_argument('--output',type=Path,required=True);args=parser.parse_args()
    controller=args.controller.resolve();output=args.output.resolve()
    manifest,paths,manifests,common=select(controller)
    if output.exists() or output.is_relative_to(controller) or any(output.is_relative_to(d) for group in paths for d in group):
        parser.error('Use a new output directory outside immutable raw evidence')
    rows=[]; timeline_rows=[]; verified=[]
    for directories,data in zip(paths,manifests):
        pair=replicated.pairs.review(*directories);verified.append(pair)
        for variant,d,m in zip(['A','B'],directories,data):
            assessment=recovery.review(d)
            reference=next(x for x in manifest['runs'] if x['runId']==m['runId'])['recoveryVerdict']
            if assessment != reference:
                raise ValueError('Raw recovery assessment differs from controller')
            bins,outside=timeline(d,m,assessment,variant,pair['pair']);timeline_rows.extend(bins)
            row=replicated.trial_row(pair[variant],variant,pair['pair'])
            row.update(recoveryStatus=assessment['status'],sustainedRecoverySeconds=assessment['sustainedRecoverySeconds'],
                       recoveryResolutionSeconds=assessment['resolutionSeconds'],max5sGeneratorCores=assessment['max5sGeneratorCores'],
                       requestsOutsideTimelineWindow=outside)
            rows.append(row)
    report={'status':'verified-exploratory-recovery-campaign','controllerSha256':r.digest(controller/'manifest.json'),
            'profile':common['profile'],'environment':common,'independentPairs':len(paths),'trials':rows,'timeline':timeline_rows,
            'verifiedPairs':verified,'fullPhase5Acceptance':'not-assessed',
            'limitations':['Five-second recovery bins do not measure instantaneous recovery.',
                           'Boundary requests remain in complete raw and per-trial totals.',
                           'Five independent pairs; no pooled-request confidence interval.',
                           'v1 recovery evidence is excluded; E1/E2 remain separate experiments.']}
    output.mkdir(parents=True)
    r.atomic(output/'report.json',report)
    for name,data in [('trials',rows),('timeline',timeline_rows)]:
        with (output/(name+'.csv')).open('w',newline='') as f:
            writer=csv.DictWriter(f,fieldnames=list(data[0]));writer.writeheader();writer.writerows(data)
    version=render(report,output)
    r.atomic(output/'provenance.json',{'scriptSha256':r.digest(Path(__file__)), 'matplotlib':version,
                                     'artifacts':{p.name:r.digest(p) for p in sorted(output.iterdir())}})

if __name__=='__main__':main()
