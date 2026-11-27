"""Read-only evidence audit; verification is not a campaign acceptance verdict."""
import argparse
import hashlib
import importlib.util
import json
import re
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('summaries', ROOT/'bench/report/summarize.py')
summaries = importlib.util.module_from_spec(spec)
spec.loader.exec_module(summaries)
REQUIRED = {'events.db', 'warmup-requests.ndjson', 'measure-requests.ndjson',
            'process-samples.csv', 'db-verification.json', 'summary.json'}


def digest(path):
    with path.open('rb') as source:
        return hashlib.file_digest(source, 'sha256').hexdigest()


def local_file(directory, name):
    path = Path(name)
    if path.is_absolute() or '..' in path.parts:
        raise ValueError('Unsafe artifact path: '+name)
    result = (directory/path).resolve()
    if not result.is_relative_to(directory.resolve()) or not result.is_file():
        raise ValueError('Missing or external artifact: '+name)
    return result


def check_inventory(directory, manifest):
    if manifest.get('runId') != directory.name:
        raise ValueError('Run identity differs from directory name')
    status = manifest.get('status')
    if status not in ('valid', 'invalid'):
        raise ValueError('Unfinished or unsupported measurement status: '+str(status))
    validity = manifest.get('validity', {})
    if status == 'valid' and (validity.get('checksPassed') is not True or validity.get('reasons') != []):
        raise ValueError('Valid status contradicts validity fields')
    if status == 'invalid' and (validity.get('checksPassed') is not False or not validity.get('reasons')):
        raise ValueError('Invalid measurement lacks explicit failed validity evidence')
    artifacts = manifest.get('artifacts', {})
    if not artifacts or (status == 'valid' and not REQUIRED.issubset(artifacts)):
        raise ValueError('Missing required artifact inventory')
    for name, expected in artifacts.items():
        if not re.fullmatch('[0-9a-f]{64}', expected):
            raise ValueError('Invalid artifact digest: '+name)
        if digest(local_file(directory, name)) != expected:
            raise ValueError('Artifact changed: '+name)
    return len(artifacts)


def review_run(directory, expected=None):
    directory = directory.resolve()
    manifest_path = directory/'manifest.json'
    original_hash = digest(manifest_path)
    manifest = json.loads(manifest_path.read_text())
    expected = expected or {}
    if expected.get('manifestSha256', original_hash) != original_hash:
        raise ValueError('Controller manifest hash differs from run manifest')
    if expected.get('status', manifest.get('status')) != manifest.get('status'):
        raise ValueError('Controller measurement status differs from run manifest')
    variants = {'typescript': 'A-typescript', 'rust': 'B-rust-equivalent'}
    if expected.get('variant') in variants and manifest.get('variant') != variants[expected['variant']]:
        raise ValueError('Controller variant differs from run manifest')
    count = check_inventory(directory, manifest)
    report = summaries.review(directory)
    # Detect concurrent mutation across the audit, including mutable WAL sidecars.
    check_inventory(directory, manifest)
    if digest(manifest_path) != original_hash:
        raise ValueError('Manifest changed during audit')
    return {'runId': manifest['runId'], 'auditStatus': 'verified',
            'measurementStatus': report['status'], 'scope': manifest['scope'],
            'variant': manifest['variant'], 'manifestSha256': original_hash,
            'artifactsChecked': count, 'invalidReasons': report.get('reasons', []),
            'databaseRechecked': report['status'] == 'valid',
            'databaseVerification': report.get('databaseVerification'),
            'limitation': None if report['status'] == 'valid' else
            'Invalid measurement retained; artifact integrity checked, no fresh database assertion.'}


def collect(directories, controller=None):
    selected = [(Path(p).resolve(), {}) for p in directories]
    provenance = None
    if controller:
        directory = Path(controller).resolve()
        manifest_path = directory/'manifest.json'
        manifest = json.loads(manifest_path.read_text())
        provenance = {'directory': directory.name, 'manifestSha256': digest(manifest_path),
                      'recordedStatus': manifest['status']}
        for item in manifest['runs']:
            run_id = item['runId']
            if not re.fullmatch('[A-Za-z0-9_-]+', run_id):
                raise ValueError('Unsafe controller run identifier')
            selected.append((directory.parent/run_id, item))
    if not selected:
        raise ValueError('No measurement runs selected; an empty campaign is not evidence')
    identities = [p.name for p, _ in selected]
    if len(set(identities)) != len(identities):
        raise ValueError('Duplicate run identity; cannot count a trial twice')
    return selected, provenance


def audit(selected, controller=None):
    rows = []
    for directory, expected in selected:
        try:
            row = review_run(directory, expected)
        except (OSError, ValueError, KeyError, TypeError, RuntimeError) as error:
            row = {'runId': directory.name, 'auditStatus': 'error',
                   'error': type(error).__name__+': '+str(error)}
        rows.append(row)
        print(directory.name+': '+row['auditStatus'], file=sys.stderr, flush=True)
    counts = Counter(x.get('measurementStatus', 'audit-error') for x in rows)
    return {'status': 'evidence-verified' if not counts['audit-error'] else 'evidence-errors',
            'auditScriptSha256': digest(Path(__file__)), 'controller': controller,
            'counts': dict(counts), 'runs': rows,
            'limitations': [
                'This checks selected evidence, not campaign completeness, pairing, SLO or statistical sufficiency.',
                'Invalid measurements remain invalid even when their artifacts verify.',
                'Hashes detect inconsistency, not coordinated rewriting of both evidence and manifests.',
                'Historical provenance is recorded, not a fresh build or thermal-control claim.']}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('runs', nargs='*', help='Existing immutable measurement directories')
    parser.add_argument('--controller', help='Existing campaign/pilot directory whose runs to audit')
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    selected, controller = collect(args.runs, args.controller)
    output = args.output.resolve()
    protected = [p for p, _ in selected]
    if args.controller:
        protected.append(Path(args.controller).resolve())
    if any(output.is_relative_to(p) for p in protected):
        parser.error('Write the audit outside the immutable input directories')
    if output.exists():
        parser.error('Use a new output path; existing audit evidence is immutable')
    report = audit(selected, controller)
    output.parent.mkdir(parents=True, exist_ok=True)
    with output.open('x') as target:
        json.dump(report, target, indent=2)
        target.write('\n')
    return 0 if report['status'] == 'evidence-verified' else 1


if __name__ == '__main__':
    raise SystemExit(main())
