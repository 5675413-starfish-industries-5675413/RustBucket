"""Execute the predeclared rate envelope without replacing failed observations."""
import argparse
import importlib.util
import json
import re
import signal
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

spec = importlib.util.spec_from_file_location('pairs', Path(__file__).resolve().parents[1]/'report/pair.py')
pairs = importlib.util.module_from_spec(spec); spec.loader.exec_module(pairs)
r = pairs.summaries.r


def run(campaign):
    plan_path = r.ROOT/'bench/workloads/calibration-plan.json'
    plan = json.loads(plan_path.read_text())
    out = r.ROOT/'results/raw'/campaign
    out.mkdir(parents=True, exist_ok=False)
    manifest = {'status': 'incomplete', 'plan': plan, 'planSha256': r.digest(plan_path),
                'startedUtc': datetime.now(timezone.utc).isoformat(), 'runs': [], 'pairs': []}
    r.atomic(out/'manifest.json', manifest)
    try:
        for rate, order in zip(plan['rates'], plan['order'], strict=True):
            names = {}
            for variant in order:
                name = f'{campaign}-{rate}-{variant}'; names[variant] = name
                command = [sys.executable, 'bench/runner/run.py', '--variant', variant,
                           '--profile', plan['profile'], '--calibration', '--rate', str(rate),
                           '--run-id', name, '--pair', f'c{rate:04}']
                with (out/(name+'.log')).open('w') as log:
                    child = subprocess.Popen(command, cwd=r.ROOT, stdout=log, stderr=subprocess.STDOUT)
                    try:
                        code = child.wait(timeout=300)
                    finally:
                        if child.poll() is None:
                            child.send_signal(signal.SIGINT)
                            try: child.wait(timeout=30)
                            except subprocess.TimeoutExpired: child.kill(); child.wait()
                result = json.loads((r.ROOT/'results/raw'/name/'manifest.json').read_text())
                if any(result['profile'].get(k) != v for k,v in plan['durations'].items()):
                    raise RuntimeError('Calibration duration differs from predeclared plan')
                item = {'runId': name, 'rate': rate, 'variant': variant, 'exitCode': code,
                        'status': result['status'], 'validity': result['validity']}
                manifest['runs'].append(item); r.atomic(out/'manifest.json', manifest)
                print(json.dumps(item), flush=True)
            latest = manifest['runs'][-2:]
            if all(x['status']=='valid' for x in latest):
                report = pairs.review(*(r.ROOT/'results/raw'/names[v] for v in ['typescript','rust']))
                r.atomic(out/f'pair-{rate}.json', report)
                manifest['pairs'].append({'rate': rate, 'status': 'matched-exploratory', 'report': f'pair-{rate}.json'})
            else:
                manifest['pairs'].append({'rate': rate, 'status': 'invalid-no-comparison'})
        manifest['status'] = 'complete-calibration'
    except BaseException as error:
        manifest.update(status='incomplete', error=type(error).__name__+': '+str(error))
    finally:
        manifest['finishedUtc'] = datetime.now(timezone.utc).isoformat()
        r.atomic(out/'manifest.json', manifest)
    return 0 if manifest['status']=='complete-calibration' and all(x['status']=='valid' for x in manifest['runs']) else 1


if __name__=='__main__':
    parser = argparse.ArgumentParser(); parser.add_argument('--campaign-id', required=True)
    args = parser.parse_args()
    if not re.fullmatch('[A-Za-z0-9_-]{1,64}', args.campaign_id): parser.error('Use a safe campaign identifier')
    raise SystemExit(run(args.campaign_id))
