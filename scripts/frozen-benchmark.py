"""Reproduce historical A/B in an isolated, fixed-revision clone.

Never changes service selection or validity gates in the original runner.
"""
import argparse
import json
from pathlib import Path
import subprocess
import sys
import uuid

ROOT = Path(__file__).resolve().parents[1]
COMPARISON = 'a9fe4b08215db3b34df6fa135993efa65f9d403b'
BASELINES = {
    'baseline/typescript-v1': '041d5eaed0c1330e7dcde175afb576dc90ef49f0',
    'baseline/rust-equivalent-v1': '8d3aa36d30137a3dde5ec7de3c352c96a36438ed',
}


def command(args, cwd, capture=False):
    result = subprocess.run(args, cwd=cwd, check=True, text=True,
                            stdout=subprocess.PIPE if capture else None)
    return result.stdout.strip() if capture else None


def verify_checkout(directory):
    directory = Path(directory).resolve()
    top = Path(command(['git', 'rev-parse', '--show-toplevel'], directory, True)).resolve()
    if top != directory or directory == ROOT or directory in ROOT.parents:
        raise RuntimeError('Expected a separate clone, not the active checkout or its ancestor')
    if command(['git', 'rev-parse', 'HEAD'], directory, True) != COMPARISON:
        raise RuntimeError('Comparison checkout is not at the fixed reviewed revision')
    for tag, expected in BASELINES.items():
        if command(['git', 'rev-parse', tag + '^{commit}'], directory, True) != expected:
            raise RuntimeError('Frozen baseline tag changed: ' + tag)
    # Includes staged changes and new non-ignored source; never resets user files.
    if command(['git', 'status', '--porcelain', '--untracked-files=all'], directory, True):
        raise RuntimeError('Comparison source has local changes; refusing to run')
    return directory


def prepare(directory):
    directory = Path(directory).resolve()
    if directory == ROOT or directory in ROOT.parents:
        raise RuntimeError('Destination must be a separate clone')
    if not directory.exists():
        directory.parent.mkdir(parents=True, exist_ok=True)
        command(['git', 'clone', '--no-hardlinks', '--no-checkout', str(ROOT), str(directory)], ROOT)
        command(['git', 'checkout', '--detach', COMPARISON], directory)
        # This is an experiment checkout, never a publishing destination.
        command(['git', 'remote', 'set-url', '--push', 'origin', 'DISABLED'], directory)
    return verify_checkout(directory)


def run(args):
    if args.action == 'prepare':
        directory = prepare(args.checkout)
        print(json.dumps({'checkout': str(directory), 'comparisonCommit': COMPARISON,
                          'baselines': BASELINES, 'status': 'source-verified-not-built'}))
        return
    directory = verify_checkout(args.checkout)
    python = str(directory / '.venv/bin/python')
    if args.action == 'setup':
        command(['npm', 'ci'], directory)
        command(['cargo', 'fetch', '--locked'], directory)
        command([sys.executable, '-m', 'venv', '.venv'], directory)
        command([python, '-m', 'pip', 'install', '-r', 'bench/report/requirements.txt'], directory)
    elif args.action == 'build':
        # The original verifier builds both production services and checks the
        # tagged binary hashes. A different host fails instead of blessing it.
        code = ('import json; from bench.runner.run import verify_frozen; '
                'print(json.dumps({v: verify_frozen(v) for v in ("typescript", "rust")}))')
        result = json.loads(command([python, '-c', code], directory, True))
        evidence = directory / 'work' / ('frozen-build-' + uuid.uuid4().hex + '.json')
        evidence.parent.mkdir(exist_ok=True)
        with evidence.open('x') as output:
            json.dump({'comparisonCommit': COMPARISON, 'verifiedBuilds': result}, output, indent=2)
            output.write('\n')
        print(str(evidence))
    elif args.action == 'smoke':
        if not args.run_id:
            raise ValueError('smoke requires --run-id')
        command([python, 'bench/runner/run.py', '--smoke', '--variant', args.variant,
                 '--profile', args.profile, '--run-id', args.run_id, '--pair', args.pair], directory)
    elif args.action in ('plan', 'campaign'):
        if not args.campaign_id:
            raise ValueError('plan/campaign requires --campaign-id')
        invocation = [python, 'bench/runner/campaign.py', '--campaign-id', args.campaign_id]
        if args.action == 'plan':
            invocation.append('--dry-run')
        command(invocation, directory)
    verify_checkout(directory)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=['prepare', 'setup', 'build', 'smoke', 'plan', 'campaign'])
    parser.add_argument('--checkout', type=Path, default=ROOT/'work/frozen-comparison-v1')
    parser.add_argument('--variant', choices=['typescript', 'rust'], default='typescript')
    parser.add_argument('--run-id')
    parser.add_argument('--campaign-id')
    parser.add_argument('--profile', default='write-small')
    parser.add_argument('--pair', default='p0001')
    args = parser.parse_args()
    try:
        run(args)
    except (RuntimeError, ValueError, subprocess.CalledProcessError, OSError) as error:
        print('Frozen benchmark refused/failed: ' + str(error), file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
