"""Re-audit the completed historical campaign and regenerate its tables/figures."""
import argparse
import hashlib
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PROFILES = ['write-small', 'write-batched', 'read-filtered', 'mixed-80w-20r', 'mixed-20w-80r']


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--raw-root', type=Path, default=ROOT/'results/raw')
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args(); raw = args.raw_root.resolve(); output = args.output.resolve()
    if output.exists() or output.is_relative_to(raw):
        parser.error('Use a new output directory outside immutable raw evidence')
    output.mkdir(parents=True)
    history = {'status': 'incomplete', 'scope': 'Historical exploratory Mac campaign, not a new measurement', 'commands': []}
    def save():
        (output/'reproduction.json').write_text(json.dumps(history, indent=2)+'\n')
    def run(script, *arguments):
        command = [sys.executable, str(ROOT/'scripts'/script), *map(str, arguments)]
        entry = {'command': command}; history['commands'].append(entry); save()
        with (output/f'step-{len(history["commands"]):02}.log').open('w') as log:
            result = subprocess.run(command, cwd=ROOT, stdout=log, stderr=subprocess.STDOUT, timeout=1800)
        entry['exitCode'] = result.returncode; save()
        result.check_returncode()
    try:
        inputs = []
        for case, profile in enumerate(PROFILES, 1):
            arguments = []
            for trial in range(1, 6):
                prefix = f'mac-exploratory-001-e1-{case:02}-{trial:02}'
                arguments += ['--pair', raw/(prefix+'-typescript'), raw/(prefix+'-rust')]
            directory = output/('e1-'+profile)
            run('report-replicated-pairs.py', *arguments, '--output', directory)
            inputs += ['--input', directory]
        run('report-equal-load-overview.py', *inputs, '--raw-root', raw, '--output', output/'e1-overview')
        run('report-capacity-campaign.py', '--controller', raw/'mac-exploratory-001-continuation-001', '--output', output/'capacity')
        run('report-recovery-campaign.py', '--controller', raw/'mac-recovery-v2-002-continuation-001', '--output', output/'recovery')
        actual = json.loads((output/'e1-overview/comparison.json').read_text())['rows']
        expected = json.loads((ROOT/'docs/evidence/equal-load-comparison.json').read_text())['rows']
        if actual != expected:
            raise RuntimeError('Regenerated E1 statistics differ from the reviewed evidence')
        history['status'] = 'verified-and-regenerated'
        history['artifactSha256'] = {str(p.relative_to(output)): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in sorted(output.rglob('*')) if p.is_file() and p.name != 'reproduction.json'}
    except BaseException as error:
        history['error'] = type(error).__name__+': '+str(error)
        raise
    finally:
        save()


if __name__ == '__main__':
    main()
