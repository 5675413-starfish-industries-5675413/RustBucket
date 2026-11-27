"""Real local preliminary runs. Failed runs retain atomic invalid manifests."""
import argparse
import csv
from contextlib import closing
import hashlib
import json
import os
import platform
import queue
import shutil
import signal
import sqlite3
import statistics
import subprocess
import sys
import threading
import time
from datetime import datetime, timezone
from pathlib import Path

import psutil

ROOT = Path(__file__).resolve().parents[2]
BASELINE = 'baseline/typescript-v1'
RUST_BASELINE = 'baseline/rust-equivalent-v1'


def digest(path):
    h = hashlib.sha256()
    with Path(path).open('rb') as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b''):
            h.update(chunk)
    return h.hexdigest()


def atomic(path, data):
    temp = path.with_suffix('.tmp')
    temp.write_text(json.dumps(data, indent=2, sort_keys=True) + '\n')
    temp.replace(path)


def expand_records(records, profile, pair, fixtures=None):
    """Reconstruct v2/v3 inputs and match the hash of actual sent bytes."""
    if not any(x.get('ledgerVersion') in (2, 3) for x in records):
        return records
    if fixtures is None:
        fixtures = json.loads((ROOT/'bench/datasets/fixtures.json').read_text())['fixtures']
    expanded = []
    for record in records:
        if record.get('kind') == 'schedulerBoundary':
            expanded.append(record); continue
        if record.get('ledgerVersion') not in (2, 3):
            raise RuntimeError('Mixed or unsupported ledger versions')
        i = record['iteration']; phase = record['phase']
        if type(i) is not int or i < 0 or phase not in ['warmup', 'measure']:
            raise RuntimeError('Invalid ledger iteration/phase')
        value = (i + profile['seed']) & 0xffffffff
        write = ((value * 2654435761) & 0xffffffff) % 100 < profile['writePercent']
        base = ((value * 1664525) & 0xffffffff) % len(fixtures)
        events = [{'id': f"{pair}-{phase}-{profile['name']}-{i}-{j}", **fixtures[(base+j)%len(fixtures)]}
                  for j in range(profile['batchSize'])] if write else []
        path = '/v1/logs' if write else f"/v1/logs?service={fixtures[base]['service']}&level={fixtures[base]['level']}&limit=100"
        body = json.dumps({'events': events}, ensure_ascii=False, separators=(',', ':')).encode() if write else b''
        expected = hashlib.sha256(body).hexdigest() if write else None
        if (record['method'] != ('POST' if write else 'GET') or record['path'] != path or
                (record['ledgerVersion'] == 2 and record['bodyBytes'] != len(body)) or record['bodySha256'] != expected):
            raise RuntimeError('Reconstructed input differs from actual request hash or metadata')
        expanded.append({**record, 'events': events, 'bodyBytes': len(body)})
    return expanded


def command(args, **kwargs):
    return subprocess.run(args, check=True, capture_output=True, text=True, cwd=ROOT, **kwargs).stdout.strip()


def service_command(variant):
    return ['node', 'services/typescript/dist/main.js'] if variant == 'typescript' else ['target/release/rustbucket']


def verify_frozen(variant='typescript'):
    baseline = BASELINE if variant == 'typescript' else RUST_BASELINE
    sha = command(['git', 'rev-parse', baseline])
    paths = ['services/typescript', 'spec', 'storage', 'package.json', 'package-lock.json', 'tsconfig.json', '.node-version']
    if variant == 'rust':
        paths = ['services/rust', 'Cargo.toml', 'Cargo.lock', 'rust-toolchain.toml', 'spec', 'storage', 'tests/interop']
    paths += ['tests/contract','tests/harness','tests/fixtures','tests/service','scripts/inspect-db.py','scripts/check-schema.py','scripts/validate-spec.ts']
    command(['git', 'diff', '--exit-code', baseline, '--', *paths])
    untracked = command(['git', 'ls-files', '--others', '--exclude-standard', '--', *paths])
    if untracked:
        raise RuntimeError('Untracked files in frozen source: ' + untracked)
    command(['npm', 'run', 'build:ts'] if variant == 'typescript' else ['cargo', 'build', '--locked', '--release'])
    # Read evidence from the tag, not mutable working-tree documentation.
    evidence = json.loads(command(['git', 'show', baseline + ':docs/evidence/' + variant + '-runtime.json']))
    for path, expected in evidence['hashes'].items():
        if digest(ROOT / path) != expected:
            raise RuntimeError('Frozen build hash mismatch: ' + path)
    hashes=dict(evidence['hashes'])
    if variant=='typescript':
        loaded=json.loads(command(['node','--input-type=commonjs','-e',"const DB=require('better-sqlite3');const db=new DB(':memory:');const paths=Object.keys(require.cache).filter(p=>p.endsWith('.node'));db.close();process.stdout.write(JSON.stringify(paths));"]))
        if len(loaded)!=1:raise RuntimeError('Could not identify the loaded SQLite native module')
        native=str(Path(loaded[0]).relative_to(ROOT))
        hashes[native]=digest(ROOT/native)
    return sha, hashes


def prepare_db(path, profile):
    fixtures = json.loads((ROOT / 'bench/datasets/fixtures.json').read_text())['fixtures']
    with closing(sqlite3.connect(path, isolation_level=None)) as db:
        db.execute('PRAGMA page_size=4096')
        db.execute('PRAGMA journal_mode=WAL')
        db.executescript('BEGIN IMMEDIATE;\n' + (ROOT / 'storage/schema.sql').read_text() + '\nCOMMIT;')
        db.execute('BEGIN IMMEDIATE')
        for i in range(profile['seedRows']):
            e = fixtures[i % len(fixtures)]
            ms = int(datetime.fromisoformat(e['timestamp'].replace('Z', '+00:00')).timestamp() * 1000)
            db.execute('INSERT INTO logs VALUES (?,?,?,?,?)', (f'seed-{i:06}', ms, e['service'], e['level'], e['message']))
        db.execute('COMMIT')
        checkpoint = list(db.execute('PRAGMA wal_checkpoint(TRUNCATE)').fetchone())
    return {'sha256': digest(path), 'seedRows': profile['seedRows'], 'checkpoint': checkpoint, 'sqliteVersion': sqlite3.sqlite_version}


def inspect_db(path, records, seed_rows):
    acknowledged = {}
    rejected = set()
    ambiguous = set()
    for r in records:
        if r['method'] != 'POST':
            continue
        if r['status'] == 201:
            if r['accepted'] != len(r['events']):
                raise RuntimeError('201 accepted count mismatch')
            for e in r['events']:
                if e['id'] in acknowledged:
                    raise RuntimeError('Repeated acknowledged ID')
                acknowledged[e['id']] = e
        elif r['status'] == 429:
            rejected.update(e['id'] for e in r['events'])
        else:
            ambiguous.update(e['id'] for e in r['events'])
    with closing(sqlite3.connect(path.resolve().as_uri() + '?mode=ro', uri=True)) as db:
        db.execute('PRAGMA query_only=ON')
        integrity = db.execute('PRAGMA integrity_check').fetchone()[0]
        if integrity != 'ok':
            raise RuntimeError('Database integrity failed: ' + integrity)
        persisted = {r[0]: r for r in db.execute('SELECT id,timestamp_ms,service,level,message FROM logs')}
        for id, e in acknowledged.items():
            ms = int(datetime.fromisoformat(e['timestamp'].replace('Z', '+00:00')).timestamp() * 1000)
            if persisted.get(id) != (id, ms, e['service'], e['level'], e['message']):
                raise RuntimeError('Acknowledged row missing or altered: ' + id)
        if rejected.intersection(persisted):
            raise RuntimeError('Rejected event persisted')
        extra = set(persisted) - set(acknowledged) - ambiguous - {f'seed-{i:06}' for i in range(seed_rows)}
        if extra:
            raise RuntimeError('Unexpected persisted rows')
        fixtures = json.loads((ROOT / 'bench/datasets/fixtures.json').read_text())['fixtures']
        for i in range(seed_rows):
            e = fixtures[i % len(fixtures)]
            ms = int(datetime.fromisoformat(e['timestamp'].replace('Z', '+00:00')).timestamp()*1000)
            id = f'seed-{i:06}'
            if persisted.get(id) != (id, ms, e['service'], e['level'], e['message']):
                raise RuntimeError('Seed row missing or altered: '+id)
        return {'integrity': integrity, 'persistedRows': len(persisted), 'acknowledgedEvents': len(acknowledged),
                'acknowledgedExactMatches': len(acknowledged), 'rejectedEventsAbsent': len(rejected),
                'ambiguousEvents': len(ambiguous), 'ambiguousPersisted': len(ambiguous.intersection(persisted)),
                'userVersion': db.execute('PRAGMA user_version').fetchone()[0],
                'indexes': list(db.execute("SELECT name,sql FROM sqlite_master WHERE type='index' ORDER BY name")),
                'sqliteInspectorVersion': sqlite3.sqlite_version}


class Sampler:
    def __init__(self, output, db, service):
        self.output, self.db, self.service = output, db, psutil.Process(service.pid)
        self.generator = None
        self.phase = 'idle'
        self.stop_event = threading.Event()
        self.errors = []
        self.rows = []
        self.thread = threading.Thread(target=self.run, daemon=True)
        self.start = time.monotonic()

    def run(self):
        target = time.monotonic()
        with self.output.open('w', newline='') as f:
            fields = ['monotonic', 'wallTimeSeconds', 'offset', 'phase', 'role', 'pid', 'rssBytes', 'userSeconds', 'systemSeconds', 'dbBytes', 'walBytes', 'shmBytes', 'sampleCostSeconds']
            writer = csv.DictWriter(f, fieldnames=fields)
            writer.writeheader()
            while not self.stop_event.is_set():
                began = time.monotonic()
                wall_time = time.time()
                processes = [('service', self.service), ('runner', psutil.Process())]
                generator = self.generator
                if generator is not None:
                    processes.append(('generator', generator))
                for role, process in processes:
                    try:
                        with process.oneshot():
                            cpu, rss = process.cpu_times(), process.memory_info().rss
                        sizes = []
                        for suffix in ['', '-wal', '-shm']:
                            file = Path(str(self.db) + suffix)
                            try:
                                sizes.append(file.stat().st_size)
                            except FileNotFoundError:
                                sizes.append(0)
                        row = dict(zip(fields, [began, wall_time, began-self.start, self.phase, role, process.pid, rss, cpu.user, cpu.system, *sizes, time.monotonic()-began]))
                        self.rows.append(row)
                        writer.writerow(row)
                    except (psutil.NoSuchProcess, psutil.ZombieProcess):
                        if role == 'service' and not self.stop_event.is_set():
                            self.errors.append('Service vanished during sampling')
                    except psutil.Error as e:
                        self.errors.append(type(e).__name__ + ':' + role)
                f.flush()
                target += 0.2
                self.stop_event.wait(max(0, target-time.monotonic()))

    def stop(self):
        self.stop_event.set()
        self.thread.join(timeout=5)
        if self.thread.is_alive():
            raise RuntimeError('Sampler failed to stop')


def terminate(process, sig=signal.SIGTERM, timeout=12):
    if process and process.poll() is None:
        os.killpg(process.pid, sig)
        try:
            process.wait(timeout=timeout)
        except subprocess.TimeoutExpired:
            os.killpg(process.pid, signal.SIGKILL)
            process.wait(timeout=3)
            raise RuntimeError('Process missed shutdown deadline')


def start_service(db, out, variant='typescript'):
    env = {'PATH': os.environ['PATH'], 'HOST': '127.0.0.1', 'PORT': '0', 'DB_PATH': str(db.resolve())}
    errors = (out / 'service.ndjson').open('w')
    process = subprocess.Popen(service_command(variant), cwd=ROOT, env=env,
                               stdout=subprocess.PIPE, stderr=errors, text=True, start_new_session=True)
    ready = queue.Queue()
    def read():
        for line in process.stdout:
            ready.put(line)
    threading.Thread(target=read, daemon=True).start()
    try:
        line = ready.get(timeout=10)
        event = json.loads(line)
        if event['event'] != 'ready':
            raise RuntimeError('Missing readiness event')
        import urllib.request
        with urllib.request.urlopen(f"http://127.0.0.1:{event['port']}/health", timeout=3) as response:
            if json.load(response) != {'status':'ok'}:
                raise RuntimeError('Health failed')
        return process, event['port'], errors
    except BaseException:
        terminate(process, signal.SIGKILL)
        errors.close()
        raise


def summarize(records, samples, profile):
    measured = [r for r in records if r['phase'] == 'measure']
    outcomes = {}
    latencies = {}
    for r in measured:
        key = f"{r['method']}:{r['status']}"
        outcomes[key] = outcomes.get(key, 0) + 1
        latencies.setdefault(key, []).append(r['durationMs'])
    def percentile(data, p):
        data = sorted(data)
        index = (len(data)-1)*p
        lo = int(index)
        return data[lo] + (data[min(lo+1,len(data)-1)]-data[lo])*(index-lo)
    latency = {k: {'n': len(v), 'p50Ms': percentile(v,.5), 'p95Ms': percentile(v,.95), 'p99Ms': percentile(v,.99)} for k,v in latencies.items()}
    sampled = {}
    for phase in ['idle','warmup','measure','cooldown']:
        for role in ['service','generator','runner']:
            values = [r for r in samples if r['phase']==phase and r['role']==role]
            if len(values)<2:
                continue
            elapsed = values[-1]['monotonic']-values[0]['monotonic']
            cpu = {field:values[-1][field]-values[0][field] for field in ['userSeconds','systemSeconds']}
            sampled[phase+':'+role] = {'samples':len(values),'medianRssBytes':statistics.median(r['rssBytes'] for r in values),'peakRssBytes':max(r['rssBytes'] for r in values),'observedSeconds':elapsed,'cpu':cpu,'coresEquivalent':sum(cpu.values())/elapsed,'maxGapSeconds':max(b['monotonic']-a['monotonic'] for a,b in zip(values,values[1:])),'maxSampleCostSeconds':max(r['sampleCostSeconds'] for r in values)}
    duration = profile['measureSeconds']
    return {'measurementSeconds':duration,'startedRequests':len(measured),'outcomes':outcomes,'latencyByMethodStatus':latency,'successfulEventsPerSecond':sum(len(r['events']) for r in measured if r['method']=='POST' and r['status']==201)/duration,'successfulGetRequestsPerSecond':outcomes.get('GET:200',0)/duration,'samples':sampled}


def run(args):
    os.chdir(ROOT)
    variant = getattr(args, 'variant', 'typescript')
    profile = json.loads((ROOT / 'bench/workloads' / (args.profile+'.json')).read_text())
    calibration = getattr(args, 'calibration', False)
    if calibration:
        profile.update(warmupSeconds=10, measureSeconds=30, cooldownSeconds=5, idleSeconds=2)
        if profile.get('stages'):
            raise ValueError('Short calibration is only supported for constant-rate profiles')
    if getattr(args, 'rate', None) is not None:
        if args.rate < 1 or profile.get('stages'):
            raise ValueError('Rate override requires a positive constant rate')
        profile['rate'] = args.rate
    if args.smoke:
        profile.update(warmupSeconds=2, measureSeconds=10, cooldownSeconds=2, idleSeconds=1)
        profile.pop('stages', None)
    out = ROOT / 'results/raw' / args.run_id
    out.mkdir(parents=True, exist_ok=False)
    manifest = {'status':'invalid','runId':args.run_id,'startedUtc':datetime.now(timezone.utc).isoformat(),'variant':'A-typescript' if variant=='typescript' else 'B-rust-equivalent','scope':'smoke-not-publishable' if args.smoke else 'preliminary-macos-or-local-only','experiment':'E3' if profile.get('stages') else 'E1','profile':profile,'pair':args.pair,'command':sys.argv,'validity':{'checksPassed':False,'reasons':['Run incomplete']}}
    if calibration:
        manifest['scope'] = 'short-calibration-not-final'
    if getattr(args, 'capacity', False):
        if profile.get('stages'):
            raise ValueError('Capacity uses constant-rate profiles')
        manifest['experiment'] = 'E2'
    atomic(out/'manifest.json',manifest)
    process = generator = sampler = errors = None
    try:
        for tool in ['node','npm','k6','python3']:
            if not shutil.which(tool):
                raise RuntimeError('Missing prerequisite: '+tool)
        if command(['node','--version'])!='v26.13.1':
            raise RuntimeError('Wrong Node version')
        doctor = subprocess.run(['make','doctor'], cwd=ROOT, capture_output=True, text=True)
        (out/'doctor.txt').write_text(doctor.stdout+doctor.stderr)
        if doctor.returncode:
            raise RuntimeError('Doctor failed')
        sha, binaries = verify_frozen(variant)
        manifest.update(gitSha=sha,runnerGitSha=command(['git','rev-parse','HEAD']),binaryHashes=binaries,
                        runnerFiles={str(p.relative_to(ROOT)):digest(p) for p in sorted((ROOT/'bench').rglob('*')) if p.is_file() and '__pycache__' not in p.parts},
                        fixtureSha256=digest(ROOT/'bench/datasets/fixtures.json'),contractSha256=digest(ROOT/'spec/hashes.json'),schemaSha256=digest(ROOT/'storage/schema.sql'),
                        platform={'os':platform.platform(),'arch':platform.machine(),'logicalCores':os.cpu_count(),'cpu':platform.processor(),'hostLoad':os.getloadavg(),'totalMemoryBytes':psutil.virtual_memory().total},
                        tools={'node':command(['node','--version']),'k6':command(['k6','version']),'python':sys.version,'psutil':psutil.__version__},
                        caveats=['Exploratory local workstation; unrelated load, thermal and power conditions not controlled.','Load generator shares host; no general performance claim.','Client wall-time latency has 1ms resolution.'])
        manifest['tools']['rustc'] = command(['rustc', '--version', '--verbose'])
        manifest['hostIdSha256'] = hashlib.sha256(platform.node().encode()).hexdigest()
        if platform.system()=='Darwin':
            manifest['powerSettings']=command(['pmset','-g','custom'])
            manifest['powerSource']=command(['pmset','-g','batt']).splitlines()[0]
            manifest['cpuModel']=command(['sysctl','-n','machdep.cpu.brand_string'])
        db = out/'events.db'
        manifest['initialDatabase']=prepare_db(db,profile)
        process, port, errors = start_service(db,out,variant)
        manifest['service']={'pid':process.pid,'command':service_command(variant),'environment':{'HOST':'127.0.0.1','PORT':0,'DB_PATH':'events.db'},'faultHooks':False}
        sampler=Sampler(out/'process-samples.csv',db,process)
        sampler.thread.start()
        offsets={}
        def phase_wait(phase,duration):
            sampler.phase=phase;offsets[phase]={'start':time.monotonic()-sampler.start}
            print(json.dumps({'phase':phase,'seconds':duration,'run':args.run_id}),flush=True)
            if sampler.stop_event.wait(duration):
                raise RuntimeError('Unexpected sampler stop')
            offsets[phase]['end']=time.monotonic()-sampler.start
        phase_wait('idle',profile['idleSeconds'])
        records=[]
        phases=[]
        for phase in ['warmup','measure']:
            sampler.phase=phase
            duration=profile[phase+'Seconds']
            offsets[phase]={'start':time.monotonic()-sampler.start}
            print(json.dumps({'phase':phase,'seconds':duration,'run':args.run_id}),flush=True)
            commandline=['k6','run','--no-usage-report','--include-system-env-vars=false','--log-format=raw','--quiet','--no-color',
                         '--console-output',str(out/(phase+'-requests.ndjson')),'--summary-export',str(out/(phase+'-summary.json')),
                         '--out','json='+str(out/(phase+'-metrics.gz')),'-e','BASE_URL=http://127.0.0.1:'+str(port),'-e','PHASE='+phase,
                         '-e','DURATION='+str(duration),'-e','PAIR='+args.pair,'-e','PROFILE_JSON='+json.dumps(profile),'bench/k6/workload.js']
            with (out/(phase+'-k6.log')).open('w') as log:
                generator=subprocess.Popen(commandline,cwd=ROOT,stdout=log,stderr=log,start_new_session=True)
                sampler.generator=psutil.Process(generator.pid)
                code=generator.wait(timeout=duration+30)
                sampler.generator=None
                if code:
                    raise RuntimeError('k6 exited '+str(code)+' in '+phase)
            offsets[phase]['end']=time.monotonic()-sampler.start
            sampler.phase='ledger-verification'
            data=json.loads((out/(phase+'-summary.json')).read_text())
            # k6 legacy summary shape is verified by smoke runs, not guessed.
            metrics=data['metrics']
            dropped=metrics.get('dropped_iterations',{}).get('count',0)
            ledger=expand_records([json.loads(line) for line in (out/(phase+'-requests.ndjson')).read_text().splitlines() if line.strip()],profile,args.pair)
            phase_records=[r for r in ledger if r.get('kind')!='schedulerBoundary']
            boundaries=[r for r in ledger if r.get('kind')=='schedulerBoundary']
            iterations=metrics['iterations']['count']
            if len(ledger)!=iterations or len(phase_records)!=metrics['http_reqs']['count']:
                raise RuntimeError('Request ledger / completed iteration mismatch')
            phases.append({'phase':phase,'droppedIterations':dropped,'completedIterations':iterations,'requestCount':len(phase_records),'boundaryIterations':boundaries,'command':commandline})
            records.extend(phase_records)
            if process.poll() is not None:
                raise RuntimeError('Service died during load')
        phase_wait('cooldown',profile['cooldownSeconds'])
        sampler.stop()
        manifest['walBeforeStopBytes']=Path(str(db)+'-wal').stat().st_size if Path(str(db)+'-wal').exists() else 0
        terminate(process)
        if process.returncode!=0:
            raise RuntimeError('Service shutdown nonzero')
        errors.close()
        if platform.system()=='Darwin':
            manifest['powerSourceEnd']=command(['pmset','-g','batt']).splitlines()[0]
        manifest['phases']=phases;manifest['phaseOffsetsSeconds']=offsets
        sequence=[{k:r[k] for k in ['phase','iteration','method','path','events']} for r in sorted(records,key=lambda r:(r['phase'],r['iteration']))]
        manifest['requestSequenceSha256']=hashlib.sha256(json.dumps(sequence,sort_keys=True,separators=(',',':')).encode()).hexdigest()
        manifest['sqlite']=[json.loads(line) for line in (out/'service.ndjson').read_text().splitlines() if '"event":"storage_ready"' in line]
        if len(manifest['sqlite'])!=2:
            raise RuntimeError('Missing native SQLite metadata')
        verified=inspect_db(db,records,profile['seedRows']);atomic(out/'db-verification.json',verified)
        report=summarize(records,sampler.rows,profile);atomic(out/'summary.json',report)
        reasons=list(sampler.errors)
        clock_rows=[x for x in sampler.rows if x['role']=='service']
        clock_delta=max((abs((b['wallTimeSeconds']-a['wallTimeSeconds'])-(b['monotonic']-a['monotonic'])) for a,b in zip(clock_rows,clock_rows[1:])),default=0)
        manifest['maximumWallMonotonicDeltaSeconds']=clock_delta
        if clock_delta>.1:reasons.append('Wall clock discontinuity exceeds 100ms')
        if manifest.get('powerSource') != manifest.get('powerSourceEnd'):
            reasons.append('Power source changed during run')
        for phase in phases:
            if phase['droppedIterations']:
                reasons.append('Generator dropped iterations: '+phase['phase'])
            if not profile.get('stages') and phase['requestCount']!=profile['rate']*profile[phase['phase']+'Seconds']:
                reasons.append('Offered schedule incomplete: '+phase['phase'])
            if phase['phase']=='measure' and profile.get('expectedMeasureRequests') is not None and phase['requestCount']!=profile['expectedMeasureRequests']:
                reasons.append('Offered ramp schedule incomplete')
        for key,value in report['samples'].items():
            if value['maxGapSeconds']>0.5:
                reasons.append('Sampling gap >500ms: '+key)
        if 'measure:service' not in report['samples'] or 'measure:generator' not in report['samples']:
            reasons.append('Missing measured samples')
        if report['samples'].get('measure:generator',{}).get('coresEquivalent',999)>=0.8:
            reasons.append('Generator CPU headroom not established (<0.8 core conservative gate)')
        if report['samples'].get('measure:runner',{}).get('coresEquivalent',999)>=0.05:
            reasons.append('Sampler/runner overhead exceeds 0.05 core')
        if any(r['status']!=(201 if r['method']=='POST' else 200) for r in records) and not profile.get('stages') and not getattr(args,'capacity',False):
            reasons.append('Non-success HTTP outcome in equal-load run')
        if any(r['status']==201 and r['accepted']!=len(r['events']) for r in records):
            reasons.append('Incorrect acceptance count')
        manifest.update(status='invalid' if reasons else 'valid',validity={'checksPassed':not reasons,'reasons':reasons},summary=report,databaseVerification=verified)
    except BaseException as e:
        manifest['validity']={'checksPassed':False,'reasons':[type(e).__name__+': '+str(e)]}
        manifest['status']='invalid'
    finally:
        if sampler:
            sampler.stop()
        for child in [generator,process]:
            try:
                terminate(child,signal.SIGKILL)
            except Exception as e:
                manifest['status']='invalid';manifest['validity']['checksPassed']=False;manifest['validity']['reasons'].append('Cleanup: '+str(e))
        if errors and not errors.closed:
            errors.close()
        manifest['finishedUtc']=datetime.now(timezone.utc).isoformat()
        manifest['artifacts']={p.name:digest(p) for p in out.iterdir() if p.is_file() and p.name not in ['manifest.json','manifest.tmp']}
        atomic(out/'manifest.json',manifest)
        print(json.dumps({'run':args.run_id,'status':manifest['status'],'reasons':manifest['validity']['reasons']}),flush=True)
    return 0 if manifest['status']=='valid' else 1


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--profile',choices=['write-small','write-batched','read-filtered','mixed-80w-20r','mixed-20w-80r','overload-step','recovery-tail','recovery-final','recovery-final-v2','capacity-mixed'],default='write-small')
    parser.add_argument('--run-id',required=True)
    parser.add_argument('--pair',default='p0001')
    parser.add_argument('--smoke',action='store_true')
    parser.add_argument('--variant', choices=['typescript', 'rust'], default='typescript')
    parser.add_argument('--calibration', action='store_true')
    parser.add_argument('--rate', type=int)
    parser.add_argument('--capacity', action='store_true')
    args=parser.parse_args()
    if args.smoke and args.calibration:
        parser.error('Choose smoke or calibration, not both')
    if args.rate is not None and args.rate < 1:
        parser.error('--rate requires a positive value')
    if (args.rate is not None or args.capacity or args.calibration) and args.profile in ['overload-step','recovery-tail','recovery-final','recovery-final-v2']:
        parser.error('Rate overrides, capacity and short calibration require constant-rate profiles')
    if not args.run_id or any(c not in 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_' for c in args.run_id):
        parser.error('run-id must be a simple unique identifier')
    if not args.pair or len(args.pair)>16 or any(c not in 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_' for c in args.pair):
        parser.error('pair must be 1–16 safe ID characters')
    raise SystemExit(run(args))
