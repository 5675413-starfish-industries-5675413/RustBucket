"""Versioned E3-only campaign after the retained v1 scheduler-boundary failure."""
import argparse
import json
import os
import platform
import re
import signal
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

import campaign as c

ROOT = c.ROOT
PLAN = ROOT/'bench/experiments/mac-recovery-v2.json'
r = c.r


def validate(plan, profile, original):
    if plan['experiment'] != 'E3' or plan['repetitions'] != 5:
        raise ValueError('This amendment requires five E3 pairs')
    # Explicitly enumerate the only changes allowed from the original protocol.
    expected = dict(original, version=2, name='recovery-final-v2',
                    status=profile['status'], schedulerGuardSeconds=1, executorSeconds=121)
    expected['stages'] = original['stages'] + [dict(duration='0s', target=0), dict(duration='1s', target=0)]
    if profile != expected or plan['profile'] != profile['name']:
        raise ValueError('Amendment must preserve original load and gates exactly')
    if original['measureSeconds'] != 120 or original['expectedMeasureRequests'] != 71000:
        raise ValueError('Original frozen recovery profile changed')
    previous = profile['rate']; count = seconds = 0
    for stage in profile['stages']:
        duration = int(stage['duration'].removesuffix('s'))
        count += (previous + stage['target']) * duration / 2
        seconds += duration; previous = stage['target']
    if count != 71000 or seconds != 121:
        raise ValueError('Executor guard must add no arrivals')
    return {'trials': 10, 'loadSecondsPerTrial': 120, 'executorDeadlineSeconds': 121,
            'expectedMeasureRequestsPerTrial': 71000, 'maximumScheduledSeconds': 1860,
            'excludes': 'Correctness preflight, startup, graceful completion and independent verification'}


def compare_invariants(data, prior, variant):
    common = {k: data[k] for k in ['tools', 'hostIdSha256', 'fixtureSha256', 'schemaSha256',
                                  'contractSha256', 'powerSource', 'powerSettings']}
    common['platform'] = {k: v for k, v in data['platform'].items() if k != 'hostLoad'}
    native = {'binaries': data['binaryHashes'], 'sqlite': data['sqlite']}
    if common != prior['commonInvariants'] or native != prior['variantInvariants'][variant]:
        raise RuntimeError('Original environment or frozen backend invariants changed')


def run(campaign_id, plan, profile, schedule):
    sha = c.frozen_campaign(plan)
    if platform.system() != 'Darwin' or platform.machine() != 'arm64':
        raise RuntimeError('This campaign requires the original macOS ARM64 host')
    prior_path = ROOT/'results/raw'/plan['priorContinuation']/'manifest.json'
    if r.digest(prior_path) != plan['priorContinuationSha256']:
        raise RuntimeError('Prior stopped campaign changed')
    prior = json.loads(prior_path.read_text())
    if prior['status'] != 'stopped':
        raise RuntimeError('Expected retained stopped continuation')
    if 'AC Power' not in r.command(['pmset', '-g', 'batt']).splitlines()[0]:
        raise RuntimeError('AC Power is required')
    out = ROOT/'results/raw'/campaign_id
    out.mkdir(parents=True, exist_ok=False)
    manifest = {'status': 'incomplete', 'scope': plan['scope'], 'plan': plan,
                'planSha256': r.digest(PLAN), 'campaignGitSha': sha, 'schedule': schedule,
                'startedUtc': datetime.now(timezone.utc).isoformat(), 'runs': [], 'recoveryPairs': []}
    awake = None
    def save():
        r.atomic(out/'manifest.json', manifest)
    try:
        save()
        awake = subprocess.Popen(['caffeinate', '-i', '-w', str(os.getpid())],
                                 stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for index, cmd in enumerate([['make', 'verify', 'test-bench'],
                                     [sys.executable, '-m', 'unittest', 'discover', '-s', 'tests/report', '-v']]):
            log = out/f'preflight-{index}.log'
            code = c.child_run(cmd, log, 900)
            manifest.setdefault('preflights', []).append({'command': cmd, 'exitCode': code,
                                                          'log': log.name, 'sha256': r.digest(log)})
            save()
            if code:
                raise RuntimeError('Correctness/tooling preflight failed')
        for index in range(1, plan['repetitions'] + 1):
            paths = {}; assessments = {}
            for variant in (['typescript', 'rust'] if index % 2 else ['rust', 'typescript']):
                if awake.poll() is not None or c.frozen_campaign(plan) != sha:
                    raise RuntimeError('Sleep assertion or frozen source changed')
                if 'AC Power' not in r.command(['pmset', '-g', 'batt']).splitlines()[0]:
                    raise RuntimeError('AC Power is required before every trial')
                if r.digest(prior_path) != plan['priorContinuationSha256']:
                    raise RuntimeError('Prior evidence changed')
                run_id = f'{campaign_id}-e3-{index:02}-{variant}'
                cmd = [sys.executable, 'bench/runner/run.py', '--variant', variant,
                       '--profile', profile['name'], '--run-id', run_id, '--pair', f'e3v2t{index}']
                row = {'runId': run_id, 'variant': variant, 'command': cmd, 'status': 'incomplete'}
                manifest['runs'].append(row); save()
                print(json.dumps({'event': 'trial-start', 'runId': run_id}), flush=True)
                code = c.child_run(cmd, out/(run_id+'.log'), 900)
                path = ROOT/'results/raw'/run_id
                row['exitCode'] = code
                if not (path/'manifest.json').is_file():
                    row['status'] = 'launch-failed'; save()
                    raise RuntimeError(f'Runner exited {code} without a measurement manifest; see {run_id}.log')
                data = json.loads((path/'manifest.json').read_text())
                row.update(exitCode=code, status=data['status'], manifestSha256=r.digest(path/'manifest.json'))
                save()
                if code or data['status'] != 'valid':
                    raise RuntimeError('Invalid E3 measurement; retain and stop: '+run_id)
                compare_invariants(data, prior, variant)
                assessment = c.recovery.review(path)
                row['recoveryVerdict'] = assessment; save()
                if assessment['status'] == 'measurement-headroom-insufficient':
                    raise RuntimeError('Recovery generator headroom failed: '+run_id)
                # Failure to recover / absence of overload are outcomes to report,
                # never permission to retry, tune, or replace the trial.
                paths[variant] = path; assessments[variant] = assessment
                print(json.dumps({'event': 'trial-finished', 'runId': run_id,
                                  'recoveryStatus': assessment['status']}), flush=True)
            report = {'pair': c.pairs.review(paths['typescript'], paths['rust']), 'recovery': assessments}
            name = f'e3-{index:02}.json'; r.atomic(out/name, report)
            manifest['recoveryPairs'].append({'trial': index, 'report': name, 'sha256': r.digest(out/name)})
            save()
        manifest['status'] = 'collection-complete-pending-independent-review'
    except BaseException as error:
        manifest.update(status='stopped', error=type(error).__name__+': '+str(error))
    finally:
        if awake is not None and awake.poll() is None:
            awake.terminate(); awake.wait(timeout=5)
        manifest['finishedUtc'] = datetime.now(timezone.utc).isoformat(); save()
    return 0 if manifest['status'] == 'collection-complete-pending-independent-review' else 1


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--campaign-id', required=True)
    parser.add_argument('--dry-run', action='store_true')
    args = parser.parse_args()
    if not re.fullmatch('[A-Za-z0-9_-]{1,64}', args.campaign_id):
        parser.error('Use a safe unique campaign identifier')
    plan = json.loads(PLAN.read_text())
    profile = json.loads((ROOT/'bench/workloads'/f"{plan['profile']}.json").read_text())
    original = json.loads((ROOT/'bench/workloads/recovery-final.json').read_text())
    schedule = validate(plan, profile, original)
    if args.dry_run:
        print(json.dumps({'status': 'not-executed', 'requiresCommittedConfiguration': True,
                          'plan': plan, 'schedule': schedule}, indent=2))
        return 0
    def interrupted(_signal, _frame):
        raise KeyboardInterrupt('Recovery campaign interrupted')
    signal.signal(signal.SIGTERM, interrupted)
    return run(args.campaign_id, plan, profile, schedule)


if __name__ == '__main__':
    raise SystemExit(main())
