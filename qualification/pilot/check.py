"""Exercise a freshly built, trusted local kit in a disposable consumer directory."""
import argparse
import json
from pathlib import Path
import subprocess
import tempfile
import zipfile

from pack import encode, read, require, sha


def digest(path):
    return sha(path.read_bytes())


def independent(trial, result):
    study = trial / 'study'
    run = study / 'run'
    require(digest(trial / 'trial.json') == result['receipt'], 'receipt digest')
    require(digest(run / 'evidence.json') == result['evidence'], 'qualification digest')
    require(digest(trial / 'review.md') == result['review'], 'review digest')
    source = b'export const clean = (s: string) => s.trim();\n'
    for tree in ['app', 'base']:
        require((study / tree / 'normalize.ts').read_bytes() == source, 'restored source')
    data = read(run / 'evidence.json')
    for stage in ['original', 'patched', 'restored']:
        require(data['tests'][stage] == dict(passed=2, failed=0, titles=digest(study / 'base/test.mjs')),
                'test mismatch')
    binding = run / 'bundle/clean/binding'
    require(digest(binding / 'native.node') == result['binary'] == read(binding / 'build.json')['sha256'],
            'native build')
    files = read(binding / 'manifest.json')['files']
    require(len(files) == result['bindingFiles'] == 13 and
            all(digest(binding / path) == expected for path, expected in files.items()), 'binding inputs')
    require(data['results']['clean']['cases'] == result['differential'] == 238, 'case count')
    expected = {'trim-validate--3-rollback.out': 'two 🌏'}
    for phase, count, value in [('train', 10, 'one'), ('validate', 20, 'two 🌏')]:
        for block in range(-1, count):
            for mode in ['original', 'off', 'adaptive', 'fixed']:
                expected[f'trim-{phase}-{block}-{mode}.out'] = value
    require({p.name: p.read_bytes() for p in run.glob('*.out')} ==
            {k: v.encode() for k, v in expected.items()}, 'persisted data')
    expected_traces = {name[:-4] + '.jsonl' for name in expected
                       if name.endswith(('-fixed.out', '-adaptive.out'))}
    require({p.name for p in run.glob('trim-*.jsonl')} == expected_traces and
            result['traces'] == len(expected_traces), 'trace inventory')
    for i in range(20):
        trace = read(run / f'trim-validate-{i}-fixed.jsonl')['clean']
        require(trace['native'] == trace['calls'] == trace['loads'] == 1 and
                trace['js'] == trace['fallback'] == 0, 'native dispatch')
    require(result['selected'] == 'original' and result['restored'], 'recommendation or rollback')
    require(not any((trial / 'cargo-home/registry' / p).exists() for p in ['index', 'src', 'cache']),
            'Cargo registry populated')


def check(build, root):
    receipt = read(build / 'receipt.json')
    archive = build / 'rustbucket-pilot-v1.zip'
    require(digest(archive) == receipt['sha256'], 'archive mismatch')
    kit = root / 'kit'
    with zipfile.ZipFile(archive) as z:
        z.extractall(kit)
    pin = receipt['manifest']
    require(digest(kit / 'manifest.json') == pin, 'manifest mismatch')
    rejected = []

    def invoke(*args, error=None):
        p = subprocess.run(['node', kit / 'pilot.mjs', *args], cwd=root, capture_output=True,
                           timeout=480, text=True)
        if error:
            require(p.returncode == 1 and error in p.stderr, 'expected ' + error + '\n' + p.stderr[-1000:])
            rejected.append(error)
            return
        require(p.returncode == 0, p.stderr[-2500:])
        return json.loads(p.stdout)

    invoke('verify', '0' * 64, error='manifest mismatch')
    invoke('install', pin, kit / 'nested', error='install outside the kit')
    discovery = root / 'discovery'
    install = invoke('install', pin, discovery)
    require(install['doctor'] and len(install['commands']) == 11, 'CLI discovery')
    invoke('trial', pin, discovery, error='EEXIST')
    trial = root / 'trial'
    result = invoke('trial', pin, trial)
    independent(trial, result)
    audit = ['audit', pin, trial, result['receipt']]
    require(invoke(*audit)['restored'], 'initial audit')
    invoke(*audit[:-1], '0' * 64, error='trial receipt mismatch')
    run = trial / 'study/run'
    for path, error in [
        (trial / 'review.md', 'review drift'),
        (trial / 'study/app/normalize.ts', 'source differs'),
        (trial / 'study/app/test.mjs', 'test drift'),
        (run / 'evidence.json', 'evidence drift'),
        (run / 'trim-validate-1-fixed.out', 'persisted output mismatch'),
        (run / 'trim-validate-0-fixed.jsonl', 'native trace drift'),
        (run / 'trim-train-0-fixed.jsonl', 'native trace drift'),
        (run / 'trim-validate-0-adaptive.jsonl', 'native trace drift'),
        (run / 'bundle/clean/binding/src/component.rs', 'binding drift: src/component.rs'),
        (run / 'bundle/clean/binding/native.node', 'binding drift'),
        (kit / 'vendor/neon-1.1.1/src/lib.rs', 'changed kit file'),
    ]:
        original = path.read_bytes()
        try:
            path.write_bytes(b'{}')
            invoke(*audit, error=error)
        finally:
            path.write_bytes(original)
    extra = run / 'trim-validate-0-off.jsonl'
    with extra.open('xb') as f:
        f.write(b'{}')
    try:
        invoke(*audit, error='trace inventory drift')
    finally:
        extra.unlink()
    require(invoke(*audit)['restored'], 'final audit')
    return dict(schema='rustbucket/pilot-check-v1', archive=receipt['sha256'], rejected=rejected,
                trial=result, independent=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('build', type=Path)
    parser.add_argument('--keep', type=Path, help='Retain the consumer in this new private directory')
    args = parser.parse_args()
    if args.keep:
        args.keep.mkdir(mode=0o700)
        record = check(args.build, args.keep.resolve())
    else:
        with tempfile.TemporaryDirectory(prefix='rb-pilot-') as tmp:
            record = check(args.build, Path(tmp))
    with (args.build / 'check.json').open('xb') as out:
        out.write(encode(record))
    print(json.dumps(record))
