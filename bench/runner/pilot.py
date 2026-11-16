"""Run real interleaved exploratory pairs, retaining failed campaign evidence."""
import argparse
import importlib.util
import json
import re
import signal
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

spec = importlib.util.spec_from_file_location('pairs', Path(__file__).resolve().parents[1] / 'report/pair.py')
pairs = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pairs)
r = pairs.summaries.r


def run(args):
    out = r.ROOT / 'results/raw' / args.campaign_id
    out.mkdir(parents=True, exist_ok=False)
    manifest = {'status': 'invalid', 'scope': 'exploratory-pilot-not-final-campaign',
                'startedUtc': datetime.now(timezone.utc).isoformat(), 'profile': args.profile,
                'smoke': args.smoke, 'pairsRequested': args.pairs, 'runs': [], 'pairs': [],
                'orderRule': 'AB for odd pairs, BA for even pairs', 'reasons': ['Incomplete']}
    r.atomic(out / 'manifest.json', manifest)
    try:
        for i in range(1, args.pairs + 1):
            names = {}
            for variant in (['typescript', 'rust'] if i % 2 else ['rust', 'typescript']):
                run_id = f'{args.campaign_id}-{i:02}-{variant}'
                names[variant] = run_id
                command = [sys.executable, 'bench/runner/run.py', '--variant', variant,
                           '--profile', args.profile, '--run-id', run_id, '--pair', f'p{i:04}']
                if args.smoke:
                    command.append('--smoke')
                item = {'runId': run_id, 'variant': variant, 'command': command}
                manifest['runs'].append(item)
                r.atomic(out / 'manifest.json', manifest)
                with (out / (run_id + '.log')).open('w') as log:
                    child = subprocess.Popen(command, cwd=r.ROOT, stdout=log, stderr=subprocess.STDOUT)
                    try:
                        code = child.wait(timeout=600)
                    finally:
                        if child.poll() is None:
                            # Let the runner's finally block stop its separate process groups.
                            child.send_signal(signal.SIGINT)
                            try:
                                child.wait(timeout=30)
                            except subprocess.TimeoutExpired:
                                child.kill()
                                child.wait()
                item['exitCode'] = code
                print(json.dumps(item), flush=True)
                if code:
                    raise RuntimeError('Invalid run: ' + run_id)
            report = pairs.review(*(r.ROOT / 'results/raw' / names[v] for v in ['typescript', 'rust']))
            report_name = f'pair-{i:02}.json'
            r.atomic(out / report_name, report)
            manifest['pairs'].append({'pair': f'p{i:04}', 'report': report_name,
                                      'runs': names, 'reportSha256': r.digest(out / report_name)})
            r.atomic(out / 'manifest.json', manifest)
        manifest.update(status='valid-exploratory', reasons=[])
    except BaseException as error:
        manifest.update(status='invalid', reasons=[type(error).__name__ + ': ' + str(error)])
    finally:
        manifest['finishedUtc'] = datetime.now(timezone.utc).isoformat()
        r.atomic(out / 'manifest.json', manifest)
    print(json.dumps({'campaign': args.campaign_id, 'status': manifest['status'], 'reasons': manifest['reasons']}))
    return 0 if manifest['status'] == 'valid-exploratory' else 1


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--campaign-id', required=True)
    parser.add_argument('--profile', choices=['write-small', 'write-batched', 'read-filtered',
                        'mixed-80w-20r', 'mixed-20w-80r'], default='write-small')
    parser.add_argument('--pairs', type=int, default=2)
    parser.add_argument('--smoke', action='store_true')
    args = parser.parse_args()
    if not re.fullmatch('[A-Za-z0-9_-]{1,64}', args.campaign_id) or not 1 <= args.pairs <= 20:
        parser.error('Use a safe campaign ID (1–64 characters) and 1–20 pairs')
    raise SystemExit(run(args))
