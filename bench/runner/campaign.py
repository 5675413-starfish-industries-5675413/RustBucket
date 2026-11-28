"""Precommitted, interleaved exploratory E1/E2/E3 campaign; no hidden retries."""
import argparse
import importlib.util
import json
import os
import platform
import re
import signal
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PLAN = 'bench/experiments/mac-exploratory-v2.json'

def module(name, path):
    spec=importlib.util.spec_from_file_location(name, ROOT/path)
    result=importlib.util.module_from_spec(spec);spec.loader.exec_module(result)
    return result

pairs=module('pairs','bench/report/pair.py')
capacity=module('capacity','bench/report/capacity.py')
recovery=module('recovery','bench/report/recovery.py')
r=pairs.summaries.r


def validate(plan):
    if plan['repetitions']<5 or plan['recovery']['repetitions']<5 or plan['capacity']['confirmationTrials']<5:
        raise ValueError('At least five independent trials are required')
    if plan['capacity']['rates']!=sorted(set(plan['capacity']['rates'])):
        raise ValueError('Capacity rates must increase strictly')
    if not plan['capacity']['rates'] or any(x<1 for x in plan['capacity']['rates']) or any(x['rate']<1 for x in plan['equalLoad']):
        raise ValueError('Offered rates must be positive')
    profiles={c['profile'] for c in plan['equalLoad']}|{plan['capacity']['profile'],plan['recovery']['profile']}
    for name in profiles:
        p=json.loads((ROOT/'bench/workloads'/f'{name}.json').read_text())
        if [p[k] for k in ['idleSeconds','warmupSeconds','measureSeconds','cooldownSeconds']] != [5,30,120,30]:
            raise ValueError('Campaign durations must be 5/30/120/30 seconds')
        if p.get('stages'):
            guard=p.get('schedulerGuardSeconds',0)
            if guard:
                if guard!=1 or p['stages'][-2:]!=[{'duration':'0s','target':0},{'duration':'1s','target':0}]:
                    raise ValueError('Only the verified one-second zero-arrival guard is supported')
                if p.get('executorSeconds')!=121:
                    raise ValueError('Guarded executor must last 121 seconds')
            previous=p['rate']; count=0; seconds=0
            for stage in p['stages']:
                length=int(stage['duration'].removesuffix('s'));seconds+=length
                count+=(previous+stage['target'])*length/2;previous=stage['target']
            if seconds!=120+guard or count!=p['expectedMeasureRequests']:
                raise ValueError('Ramp duration/count mismatch')
    e1=len(plan['equalLoad'])*plan['repetitions']*2
    e2=2*(len(plan['capacity']['rates'])+plan['capacity']['confirmationTrials']-1)
    e3=plan['recovery']['repetitions']*2
    return {'maximumTrials':e1+e2+e3,'e1Trials':e1,'maximumE2Trials':e2,'e3Trials':e3,
            'maximumScheduledSeconds':(e1+e2+e3)*185+e3*json.loads((ROOT/'bench/workloads'/f"{plan['recovery']['profile']}.json").read_text()).get('schedulerGuardSeconds',0),
            'excludes':'Builds, test preflight, independent DB verification and report regeneration'}


def frozen_campaign(plan):
    try:r.command(['git','diff','--exit-code','HEAD','--','bench','Makefile'])
    except subprocess.CalledProcessError:
        raise RuntimeError('Commit the reviewed campaign code/configuration before measurement') from None
    if r.command(['git','ls-files','--others','--exclude-standard','--','bench','Makefile']):
        raise RuntimeError('Commit the reviewed campaign code/configuration before measurement')
    for ref,key in [(r.BASELINE,'baselineA'),(r.RUST_BASELINE,'baselineB')]:
        if r.command(['git','rev-parse',ref])!=plan[key]:raise RuntimeError('Baseline tag changed')
    r.command(['git','diff','--exit-code',r.BASELINE,'--','tests/contract','tests/harness','tests/fixtures','tests/service','scripts/inspect-db.py','spec','storage'])
    return r.command(['git','rev-parse','HEAD'])


def child_run(command, log, timeout):
    with log.open('w') as output:
        child=subprocess.Popen(command,cwd=ROOT,stdout=output,stderr=subprocess.STDOUT,start_new_session=True)
        try:return child.wait(timeout=timeout)
        finally:
            if child.poll() is None:
                os.killpg(child.pid,signal.SIGINT)
                try:child.wait(timeout=30)
                except subprocess.TimeoutExpired:os.killpg(child.pid,signal.SIGKILL);child.wait()


def run(campaign_id, plan, plan_path=PLAN):
    sha=frozen_campaign(plan)
    if platform.system()!='Darwin' or platform.machine()!='arm64':
        raise RuntimeError('This reviewed campaign targets macOS ARM64 only')
    if 'AC Power' not in r.command(['pmset','-g','batt']).splitlines()[0]:
        raise RuntimeError('The reviewed campaign requires AC Power')
    out=ROOT/'results/raw'/campaign_id;out.mkdir(parents=True,exist_ok=False)
    manifest={'status':'incomplete','scope':plan['scope'],'plan':plan,'planPath':plan_path,'planSha256':r.digest(ROOT/plan_path),
              'campaignGitSha':sha,'startedUtc':datetime.now(timezone.utc).isoformat(),
              'runs':[],'equalLoadPairs':[],'capacity':{},'recoveryPairs':[],'schedule':validate(plan)}
    awake=None
    def save():r.atomic(out/'manifest.json',manifest)
    def trial(label, variant, profile, rate, pair, is_capacity=False):
        if awake is None or awake.poll() is not None:
            raise RuntimeError('Temporary idle-sleep assertion is not active')
        if frozen_campaign(plan)!=sha:raise RuntimeError('Campaign commit changed during measurement')
        if 'AC Power' not in r.command(['pmset','-g','batt']).splitlines()[0]:
            raise RuntimeError('AC Power is required before each campaign trial')
        run_id=f'{campaign_id}-{label}-{variant}'
        cmd=[sys.executable,'bench/runner/run.py','--variant',variant,'--profile',profile,'--run-id',run_id,'--pair',pair]
        if rate is not None:cmd+=['--rate',str(rate)]
        if is_capacity:cmd+=['--capacity']
        print(json.dumps({'event':'trial-start','runId':run_id}),flush=True)
        item={'runId':run_id,'variant':variant,'label':label,'command':cmd,'status':'incomplete'}
        manifest['runs'].append(item);save()
        code=child_run(cmd,out/(run_id+'.log'),900)
        directory=ROOT/'results/raw'/run_id
        item['exitCode']=code;save()
        if not (directory/'manifest.json').is_file():
            item['status']='launch-failed';save()
            raise RuntimeError(f'Runner exited {code} without a measurement manifest: {run_id}')
        data=json.loads((directory/'manifest.json').read_text())
        item.update(exitCode=code,status=data['status'],manifestSha256=r.digest(directory/'manifest.json'))
        if code and data['status']=='valid':
            save();raise RuntimeError('Runner returned nonzero for a valid manifest: '+run_id)
        if data['status']=='valid':
            common={k:data[k] for k in ['tools','hostIdSha256','fixtureSha256','schemaSha256','contractSha256','powerSource','powerSettings']}
            common['platform']={k:v for k,v in data['platform'].items() if k!='hostLoad'}
            if manifest.setdefault('commonInvariants',common)!=common:
                raise RuntimeError('Campaign environment or common inputs changed')
            native={'binaries':data['binaryHashes'],'sqlite':data['sqlite']}
            if manifest.setdefault('variantInvariants',{}).setdefault(variant,native)!=native:
                raise RuntimeError('Variant binary or SQLite build/settings changed')
        save();print(json.dumps({'event':'trial-finished','runId':run_id,'status':data['status']}),flush=True)
        return directory,data
    try:
        save()
        awake=subprocess.Popen(['caffeinate','-i','-w',str(os.getpid())],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        manifest['idleSleepAssertion']={'command':['caffeinate','-i','-w','campaign-pid'],'pid':awake.pid};save()
        if child_run(['make','verify','test-bench'],out/'correctness-preflight.log',900):
            raise RuntimeError('Correctness preflight failed')
        if child_run([sys.executable,'-m','unittest','discover','-s','tests/report','-v'],out/'report-preflight.log',300):
            raise RuntimeError('Report/controller preflight failed')
        for case_index,case in enumerate(plan['equalLoad'],1):
            for index in range(1,plan['repetitions']+1):
                paths={}
                for variant in (['typescript','rust'] if index%2 else ['rust','typescript']):
                    path,data=trial(f'e1-{case_index:02}-{index:02}',variant,case['profile'],case['rate'],f'e1c{case_index}t{index}')
                    if data['status']!='valid':raise RuntimeError('Invalid E1 measurement: '+data['runId'])
                    paths[variant]=path
                report=pairs.review(paths['typescript'],paths['rust'])
                name=f'e1-{case_index:02}-{index:02}.json';r.atomic(out/name,report)
                manifest['equalLoadPairs'].append({'case':case,'trial':index,'report':name,'sha256':r.digest(out/name)});save()
        active={'typescript':True,'rust':True}
        for index,rate in enumerate(plan['capacity']['rates'],1):
            for variant in (['typescript','rust'] if index%2 else ['rust','typescript']):
                if not active[variant]:continue
                path,data=trial(f'e2-search-{rate}',variant,plan['capacity']['profile'],rate,f'e2r{rate}',True)
                verdict=capacity.evaluate(data,plan['slo'])
                state=manifest['capacity'].setdefault(variant,{'search':[],'confirmations':[],'candidateRate':None})
                state['search'].append({'rate':rate,'runId':data['runId'],**verdict})
                if verdict['pass']:state['candidateRate']=rate
                else:active[variant]=False
                save()
        for index in range(2,plan['capacity']['confirmationTrials']+1):
            for variant in (['typescript','rust'] if index%2 else ['rust','typescript']):
                state=manifest['capacity'][variant];rate=state['candidateRate']
                if rate is None:continue
                path,data=trial(f'e2-confirm-{index:02}',variant,plan['capacity']['profile'],rate,f'e2c{index}',True)
                state['confirmations'].append({'runId':data['runId'],**capacity.evaluate(data,plan['slo'])});save()
        for state in manifest['capacity'].values():
            state['confirmed']=state['candidateRate'] is not None and len(state['confirmations'])==plan['capacity']['confirmationTrials']-1 and all(x['pass'] for x in state['confirmations'])
            state['ceilingFound']=bool(state['search']) and state['search'][-1]['classification']=='slo-fail'
        save()
        for index in range(1,plan['recovery']['repetitions']+1):
            paths={}; assessments={}
            for variant in (['typescript','rust'] if index%2 else ['rust','typescript']):
                path,data=trial(f'e3-{index:02}',variant,plan['recovery']['profile'],None,f'e3t{index}')
                if data['status']!='valid':raise RuntimeError('Invalid recovery measurement: '+data['runId'])
                paths[variant]=path;assessments[variant]=recovery.review(path)
            report=pairs.review(paths['typescript'],paths['rust'])
            name=f'e3-{index:02}.json';r.atomic(out/name,{'pair':report,'recovery':assessments})
            manifest['recoveryPairs'].append({'trial':index,'report':name,'sha256':r.digest(out/name)});save()
        manifest['status']='complete-exploratory'
    except BaseException as error:
        manifest['error']=type(error).__name__+': '+str(error)
    finally:
        if awake is not None and awake.poll() is None:awake.terminate();awake.wait(timeout=5)
        manifest['finishedUtc']=datetime.now(timezone.utc).isoformat();save()
    return 0 if manifest['status']=='complete-exploratory' else 1


if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--campaign-id',required=True);parser.add_argument('--dry-run',action='store_true')
    parser.add_argument('--plan',choices=['bench/experiments/mac-exploratory-v1.json',PLAN],default=PLAN)
    args=parser.parse_args()
    if not re.fullmatch('[A-Za-z0-9_-]{1,64}',args.campaign_id):parser.error('Use a safe unique campaign identifier')
    plan=json.loads((ROOT/args.plan).read_text());schedule=validate(plan)
    if args.dry_run:
        print(json.dumps({'status':'not-executed','requiresCommittedConfiguration':True,'plan':plan,'schedule':schedule},indent=2))
    else:
        def interrupted(_signal,_frame):raise KeyboardInterrupt('Campaign interrupted')
        signal.signal(signal.SIGTERM,interrupted)
        raise SystemExit(run(args.campaign_id,plan,args.plan))
