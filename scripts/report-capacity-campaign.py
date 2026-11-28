"""Recompute the frozen E2 stop/confirmation decisions and expose invalid trials."""
import argparse
import csv
from datetime import datetime
import importlib.util
import json
import os
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
def module(name,path):
    spec=importlib.util.spec_from_file_location(name,ROOT/path);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m

audit=module('audit','scripts/audit-benchmark-evidence.py')
capacity=module('capacity','bench/report/capacity.py')
r=audit.summaries.r


def decisions(rows,plan):
    at=0; states={v:{'candidateRate':None,'search':[],'confirmations':[]} for v in ['typescript','rust']}
    active={v:True for v in states}
    def take(label,variant,rate):
        nonlocal at
        if at>=len(rows):raise ValueError('Incomplete capacity sequence')
        row=rows[at];at+=1
        if (row['label'],row['variant'],row['offeredRequestsPerSecond'])!=(label,variant,rate):
            raise ValueError('Capacity order/rate differs from frozen stop rules')
        return row
    for index,rate in enumerate(plan['capacity']['rates'],1):
        for variant in (['typescript','rust'] if index%2 else ['rust','typescript']):
            if not active[variant]:continue
            row=take(f'e2-search-{rate}',variant,rate);states[variant]['search'].append(row['runId'])
            if row['classification']=='slo-pass':states[variant]['candidateRate']=rate
            else:active[variant]=False
    for index in range(2,plan['capacity']['confirmationTrials']+1):
        for variant in (['typescript','rust'] if index%2 else ['rust','typescript']):
            rate=states[variant]['candidateRate']
            if rate is None:continue
            row=take(f'e2-confirm-{index:02}',variant,rate);states[variant]['confirmations'].append(row['runId'])
    if at!=len(rows):raise ValueError('Unexpected extra trials or retries')
    by_id={x['runId']:x for x in rows}
    for state in states.values():
        confirm=[by_id[x] for x in state['confirmations']]
        state['confirmed']=state['candidateRate'] is not None and len(confirm)==plan['capacity']['confirmationTrials']-1 and all(x['classification']=='slo-pass' for x in confirm)
        state['confirmedTestedRate']=state['candidateRate'] if state['confirmed'] else None
        state['stopClassification']=by_id[state['search'][-1]]['classification']
        state['exactCapacityCeilingEstablished']=False
    return states


def review(controller):
    m=json.loads((controller/'manifest.json').read_text());rows=[];common=None;native={};seen=set();last_end=None
    for item in m['runs']:
        if item.get('stage')!='E2':continue
        run_id=item['runId']
        if not run_id or run_id in seen or not all(x.isascii() and (x.isalnum() or x in '-_') for x in run_id):raise ValueError('Unsafe/repeated run')
        seen.add(run_id);d=controller.parent/run_id;verified=audit.review_run(d,item);raw=json.loads((d/'manifest.json').read_text())
        fixed={k:raw[k] for k in ['scope','experiment','fixtureSha256','contractSha256','schemaSha256','hostIdSha256','tools','runnerFiles','powerSource','powerSettings','initialDatabase']}
        fixed['profile']={k:v for k,v in raw['profile'].items() if k!='rate'}
        fixed['platform']={k:v for k,v in raw['platform'].items() if k!='hostLoad'}
        fixed['service']={k:raw['service'][k] for k in ['environment','faultHooks']}
        if common is None:common=fixed
        if fixed!=common:raise ValueError('Capacity experiment environment or fixed workload changed')
        build={k:raw[k] for k in ['gitSha','binaryHashes','sqlite']}
        if native.setdefault(item['variant'],build)!=build:raise ValueError('Variant build changed')
        start=datetime.fromisoformat(raw['startedUtc']);end=datetime.fromisoformat(raw['finishedUtc'])
        if end<=start or (last_end and start<last_end):raise ValueError('Trials overlap or have invalid timestamps')
        last_end=end
        verdict=capacity.evaluate(raw,m['plan']['slo'])
        if verdict!=item['capacityVerdict']:raise ValueError('Recomputed SLO verdict differs')
        s=raw['summary'];n=s['startedRequests'];out=s['outcomes'];lat=s['latencyByMethodStatus']
        measured=next(p for p in raw['phases'] if p['phase']=='measure')
        row={'runId':run_id,'startedUtc':raw['startedUtc'],'label':item['label'],'variant':item['variant'],'manifestSha256':verified['manifestSha256'],
             'measurementStatus':raw['status'],'classification':verdict['classification'],
             'invalidOrSloReasons':'; '.join(verdict['reasons']),
             'unexpected5xx':sum(v for k,v in out.items() if int(k.split(':')[1])>=500),
             'timeoutsOrNetworkErrors':sum(v for k,v in out.items() if k.endswith(':0')),
             'offeredRequestsPerSecond':raw['profile']['rate'],'startedRequests':n,'droppedIterations':measured['droppedIterations'],
             'httpSuccessPercent':100*sum(out.get(k,0) for k in ['POST:201','GET:200'])/n,
             'committedEventsPerSecond':s['successfulEventsPerSecond'],
             'rejections':sum(v for k,v in out.items() if k.endswith(':429')),
             'postP95Ms':lat.get('POST:201',{}).get('p95Ms'),'getP95Ms':lat.get('GET:200',{}).get('p95Ms'),
             'peakRssMiB':max(v['peakRssBytes'] for k,v in s['samples'].items() if k.endswith(':service'))/2**20,
             'serviceCores':s['samples']['measure:service']['coresEquivalent'],
             'generatorCores':s['samples']['measure:generator']['coresEquivalent']}
        rows.append(row)
    if not rows:raise ValueError('No capacity evidence selected')
    states=decisions(rows,m['plan'])
    return {'status':'verified-exploratory-capacity-campaign','controllerSha256':r.digest(controller/'manifest.json'),
            'plan':m['plan'],'environment':common,'variants':states,'trials':rows,'fullPhase5Acceptance':'not-assessed',
            'limitations':['Invalid measurements are shown as raw observations only, never service-capacity limits.',
                           'Confirmed rates are independently searched tested bounds, not equal-load comparisons.',
                           'Thermals/load uncontrolled; native SQLite compile flags differ; no relative capacity ranking.']}


def render(report,output):
    os.environ.setdefault('MPLCONFIGDIR',str(ROOT/'work/matplotlib'))
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    fig,axes=plt.subplots(2,3,figsize=(14,9),layout='constrained')
    metrics=[('httpSuccessPercent','HTTP success','% of started requests'),
             ('committedEventsPerSecond','Successful committed throughput','events/s'),
             ('droppedIterations','Generator-side drops','iterations'),
             ('postP95Ms','Successful POST p95','ms'),('getP95Ms','Successful GET p95','ms'),
             ('peakRssMiB','Peak sampled process RSS','MiB')]
    for ax,(key,title,unit) in zip(axes.flat,metrics):
        for variant,color,label in [('typescript','#326c9c','TypeScript A'),('rust','#ac552d','Rust B')]:
            rows=[x for x in report['trials'] if x['variant']==variant]
            search=[x for x in rows if 'search' in x['label'] and x['measurementStatus']=='valid']
            ax.plot([x['offeredRequestsPerSecond'] for x in search],[x[key] for x in search],color=color,label=label,linewidth=1)
            for x in rows:
                invalid=x['measurementStatus']!='valid'; confirm='confirm' in x['label']
                ax.scatter([x['offeredRequestsPerSecond']],[x[key]],
                           marker='x' if invalid else ('s' if x['classification']=='slo-fail' else 'o'),
                           color='#666666' if invalid else color,facecolors='none' if confirm else None,
                           alpha=.7,zorder=3,clip_on=False)
        ax.set(title=title,xlabel='Offered requests/s',ylabel=unit,ylim=(0,None));ax.spines[['top','right']].set_visible(False)
    axes[0,0].axhline(report['plan']['slo']['minimumHttpSuccessRate']*100,color='black',linestyle='--',linewidth=1,label='Frozen success SLO')
    axes[0,0].set_ylim(0,105);axes[0,0].legend(fontsize=8)
    fig.suptitle('Exploratory macOS ARM64 · frozen capacity search and confirmations\n'
                 'Circles: SLO pass; squares: valid SLO failure; gray ×: invalid raw observation',fontsize=13)
    dates=sorted({x['startedUtc'][:10] for x in report['trials']})
    host=report['environment']['hostIdSha256'][:8]
    provenance=f"Host {host} · UTC {', '.join(dates)} · A {report['plan']['baselineA'][:7]} / B {report['plan']['baselineB'][:7]}"
    fig.supxlabel('Open circles are fresh confirmations; lines connect valid search trials only.\n'
                  'Rust 750 requests/s is invalid (generator drops), so these results do not establish a capacity ranking.\n'
                  'Native SQLite compile flags differ; thermals/load uncontrolled.\n'+provenance,fontsize=9)
    for ext in ['png','svg']:fig.savefig(output/('capacity.'+ext),dpi=160)
    plt.close(fig);return matplotlib.__version__


def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--controller',type=Path,required=True);p.add_argument('--output',type=Path,required=True);args=p.parse_args()
    controller=args.controller.resolve();output=args.output.resolve()
    if output.exists() or output.is_relative_to(controller.parent):p.error('Use a new output outside raw evidence')
    report=review(controller);output.mkdir(parents=True)
    r.atomic(output/'report.json',report)
    with (output/'trials.csv').open('w',newline='') as f:
        w=csv.DictWriter(f,fieldnames=list(report['trials'][0]));w.writeheader();w.writerows(report['trials'])
    version=render(report,output)
    r.atomic(output/'provenance.json',{'scriptSha256':r.digest(Path(__file__)),'matplotlib':version,'artifacts':{p.name:r.digest(p) for p in sorted(output.iterdir())}})

if __name__=='__main__':main()
