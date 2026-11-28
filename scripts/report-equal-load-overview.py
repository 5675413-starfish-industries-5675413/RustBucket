"""Memory and full latency figures from five already-verified E1 pair sets."""
import argparse
import csv
import hashlib
import json
import os
from pathlib import Path
import statistics

ROOT=Path(__file__).resolve().parents[1]
PROFILES=['write-small','write-batched','read-filtered','mixed-80w-20r','mixed-20w-80r']

def digest(path):
    with path.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()


def load(directories, raw_root=None):
    raw_root=raw_root or ROOT/'results/raw'
    reports={};seen=set();provenance=[]
    for directory in directories:
        inventory=json.loads((directory/'provenance.json').read_text())
        for name,expected in inventory['artifacts'].items():
            if Path(name).name!=name or digest(directory/name)!=expected:raise ValueError('Changed/unsafe report artifact')
        m=json.loads((directory/'report.json').read_text());name=m['profile']['name']
        if name in reports or m['status']!='verified-exploratory-pair-set' or m['independentPairs']!=5:
            raise ValueError('Require distinct verified five-pair profiles')
        if len(m['trials'])!=10 or any(sum(x['variant']==v for x in m['trials'])!=5 for v in ['A','B']):
            raise ValueError('Missing independent trial values')
        for row in m['trials']:
            if row['runId'] in seen:raise ValueError('Repeated trial')
            seen.add(row['runId'])
            if row['nonSuccessPercent'] or row['droppedIterations']:
                raise ValueError('This overview requires zero-failure/drop E1 trials; use outcome-inclusive report otherwise')
            raw=raw_root/row['runId']/'manifest.json'
            if digest(raw)!=row['manifestSha256']:raise ValueError('Underlying raw manifest changed')
        reports[name]=m;provenance.append({'profile':name,'reportSha256':digest(directory/'report.json'),
                                         'provenanceSha256':digest(directory/'provenance.json')})
    if set(reports)!=set(PROFILES):raise ValueError('All five frozen E1 profiles are required')
    return reports,provenance


def render(reports,output):
    os.environ.setdefault('MPLCONFIGDIR',str(ROOT/'work/matplotlib'))
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    figures=[('memory',[(key,title,'MiB') for key,title in [('idleRssMiB','Idle process RSS'),('steadyRssMiB','Steady process RSS'),('peakRssMiB','Peak sampled process RSS')]],1,3),
             ('latency',[(method+p,method.upper()+' successful '+p[:3],'ms') for method in ['post','get'] for p in ['P50Ms','P95Ms','P99Ms']],2,3)]
    for name,metrics,nrows,ncols in figures:
        fig,axes=plt.subplots(nrows,ncols,figsize=(15,5*nrows),layout='constrained',squeeze=False)
        for ax,(key,title,unit) in zip(axes.flat,metrics):
            for index,profile in enumerate(PROFILES):
                rows=reports[profile]['trials']
                if all(x[key] is None for x in rows):
                    ax.text(.03,index,'not exercised',transform=ax.get_yaxis_transform(),color='#666666',fontsize=9)
                for variant,offset,color in [('A',-.14,'#326c9c'),('B',.14,'#ac552d')]:
                    values=[x[key] for x in rows if x['variant']==variant and x[key] is not None]
                    if not values:continue
                    ys=[index+offset+(i-2)*.025 for i in range(len(values))]
                    ax.scatter(values,ys,color=color,s=18,label=('TypeScript A' if variant=='A' else 'Rust B') if index==0 else None)
                    ax.vlines(statistics.median(values),index+offset-.10,index+offset+.10,color=color,linewidth=2)
            ax.set(title=title,xlabel=unit,yticks=range(5),yticklabels=PROFILES,xlim=(0,None),ylim=(4.6,-.6))
            ax.spines[['top','right']].set_visible(False)
        axes[0,0].legend(fontsize=8,loc='lower right')
        dates=sorted({x['startedUtc'][:10] for m in reports.values() for x in m['trials']})
        first=reports[PROFILES[0]];host=first['environment']['hostIdSha256'][:8];builds=first['verifiedPairs'][0]
        provenance=f"Host {host} · UTC {', '.join(dates)} · A {builds['A']['gitSha'][:7]} / B {builds['B']['gitSha'][:7]}"
        fig.suptitle('Exploratory macOS ARM64 · equal offered load · five independent A/B pairs per profile\n'
                     'Dots: independent trials; vertical marks: medians'+('; whole-process memory includes worker threads' if name=='memory' else ''),fontsize=12)
        fig.supxlabel('Zero failed HTTP requests and generator drops in all selected E1 runs. Latency has 1 ms client timing resolution.\n'
                      'Native SQLite compile flags differ; thermals/load uncontrolled; different profiles use different offered rates.\n'+provenance,fontsize=9)
        for ext in ['png','svg']:fig.savefig(output/('equal-load-'+name+'.'+ext),dpi=160)
        plt.close(fig)
    return matplotlib.__version__


def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--input',type=Path,action='append',required=True);parser.add_argument('--output',type=Path,required=True)
    parser.add_argument('--raw-root',type=Path,default=ROOT/'results/raw');args=parser.parse_args()
    output=args.output.resolve();directories=[p.resolve() for p in args.input]
    if output.exists() or any(output.is_relative_to(p) for p in directories):parser.error('Use a new output directory')
    reports,provenance=load(directories,args.raw_root.resolve());output.mkdir(parents=True)
    rows=[]
    for name in PROFILES:
        m=reports[name];stats=m['perTrialStatistics']
        for metric in ['idleRssMiB','steadyRssMiB','peakRssMiB','successfulEventsPerSecond','serviceCores','postP50Ms','postP95Ms','postP99Ms','getP50Ms','getP95Ms','getP99Ms']:
            a=stats['A'][metric]['median'];b=stats['B'][metric]['median']
            rows.append({'profile':name,'offeredRequestsPerSecond':m['profile']['rate'],'metric':metric,'aMedian':a,'bMedian':b,
                         'aMin':stats['A'][metric]['min'],'aMax':stats['A'][metric]['max'],'bMin':stats['B'][metric]['min'],'bMax':stats['B'][metric]['max'],
                         'bMinusA':b-a if a is not None and b is not None else None,
                         'percentBMinusAOverA':100*(b-a)/a if a and b is not None else None})
    with (output/'comparison.csv').open('w',newline='') as f:
        w=csv.DictWriter(f,fieldnames=list(rows[0]));w.writeheader();w.writerows(rows)
    (output/'comparison.json').write_text(json.dumps({'scope':'exploratory equal-load only','independentPairsPerProfile':5,'rows':rows,'inputs':provenance},indent=2)+'\n')
    version=render(reports,output)
    (output/'provenance.json').write_text(json.dumps({'scriptSha256':digest(Path(__file__)),'matplotlib':version,'artifacts':{p.name:digest(p) for p in sorted(output.iterdir())}},indent=2)+'\n')

if __name__=='__main__':main()
