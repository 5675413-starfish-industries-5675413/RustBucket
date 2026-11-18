"""Fail closed on unmatched A/B pilots; never promote local evidence to final."""
import hashlib
import importlib.util
import json
import sys
from datetime import datetime
from pathlib import Path

spec = importlib.util.spec_from_file_location('summaries', Path(__file__).with_name('summarize.py'))
summaries = importlib.util.module_from_spec(spec)
spec.loader.exec_module(summaries)


def require_equal(a, b, name):
    if a != b:
        raise RuntimeError('Unmatched pair: ' + name)


def sequence(directory):
    manifest = json.loads((directory/'manifest.json').read_text())
    records = []
    for phase in ['warmup', 'measure']:
        for line in (directory / (phase + '-requests.ndjson')).read_text().splitlines():
            row = json.loads(line)
            if row.get('kind') != 'schedulerBoundary':
                records.append(row)
    records = summaries.r.expand_records(records, manifest['profile'], manifest['pair'])
    inputs = [{k: row[k] for k in ['phase', 'iteration', 'method', 'path', 'events']}
              for row in sorted(records, key=lambda x: (x['phase'], x['iteration']))]
    return hashlib.sha256(json.dumps(inputs, sort_keys=True, separators=(',', ':')).encode()).hexdigest()


def match(a, b):
    require_equal(a['variant'], 'A-typescript', 'A variant')
    require_equal(b['variant'], 'B-rust-equivalent', 'B variant')
    for key in ['pair', 'profile', 'scope', 'experiment', 'fixtureSha256', 'contractSha256',
                'schemaSha256', 'requestSequenceSha256', 'hostIdSha256', 'tools', 'runnerFiles']:
        if key not in a or key not in b:
            raise RuntimeError('Missing pairing field: ' + key)
        require_equal(a[key], b[key], key)
    for key in ['os', 'arch', 'logicalCores', 'cpu', 'totalMemoryBytes']:
        require_equal(a['platform'][key], b['platform'][key], 'platform.' + key)
    for key in ['powerSettings', 'powerSource', 'cpuModel']:
        require_equal(a.get(key), b.get(key), key)
    require_equal(a['initialDatabase'], b['initialDatabase'], 'initial database')
    require_equal(a['service']['environment'], b['service']['environment'], 'service environment')
    require_equal(a['service']['faultHooks'], False, 'A fault hooks')
    require_equal(b['service']['faultHooks'], False, 'B fault hooks')
    if not (datetime.fromisoformat(a['finishedUtc']) <= datetime.fromisoformat(b['startedUtc']) or
            datetime.fromisoformat(b['finishedUtc']) <= datetime.fromisoformat(a['startedUtc'])):
        raise RuntimeError('Pair ran concurrently')
    native = []
    for role in ['writer', 'reader']:
        left = next(x['metadata'] for x in a['sqlite'] if x['role'] == role)
        right = next(x['metadata'] for x in b['sqlite'] if x['role'] == role)
        require_equal(left['settings'], right['settings'], role + ' SQLite settings')
        require_equal(left['version'], right['version'], role + ' SQLite version')
        options = lambda x: {o['compile_options'] for o in x['compileOptions']}
        native.append({'role': role, 'onlyA': sorted(options(left)-options(right)),
                       'onlyB': sorted(options(right)-options(left))})
    return native


def review(a_directory, b_directory):
    directories = [Path(a_directory), Path(b_directory)]
    reports = [summaries.review(d) for d in directories]
    if any(r['status'] != 'valid' for r in reports):
        raise RuntimeError('Cannot compare invalid runs')
    manifests = [json.loads((d / 'manifest.json').read_text()) for d in directories]
    for directory, manifest in zip(directories, manifests):
        require_equal(sequence(directory), manifest['requestSequenceSha256'], 'actual request sequence')
    native = match(*manifests)
    return {'status': 'matched-exploratory', 'pair': manifests[0]['pair'],
            'scope': manifests[0]['scope'], 'independentTrialsPerVariant': 1,
            'limitations': ['One pair is not a replicated campaign or a migration recommendation.',
                            'Host load/thermal conditions are not controlled.',
                            'Native SQLite compile options differ; complete stacks are compared.'],
            'nativeDifferences': native, 'A': reports[0], 'B': reports[1]}


if __name__ == '__main__':
    if len(sys.argv) != 3:
        raise SystemExit('Usage: pair.py results/raw/A_RUN results/raw/B_RUN')
    print(json.dumps(review(*sys.argv[1:]), indent=2))
