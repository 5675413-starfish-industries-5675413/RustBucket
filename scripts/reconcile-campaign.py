"""Recover a verified E1 prefix without modifying interrupted campaign evidence."""
import argparse
import importlib.util
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, ROOT/path)
    result = importlib.util.module_from_spec(spec); spec.loader.exec_module(result)
    return result


audit = load('audit', 'scripts/audit-benchmark-evidence.py')
campaign = load('campaign', 'bench/runner/campaign.py')


def schedule(plan, prefix):
    rows = []
    for case_index, case in enumerate(plan['equalLoad'], 1):
        for index in range(1, plan['repetitions']+1):
            for variant in (['typescript', 'rust'] if index % 2 else ['rust', 'typescript']):
                label = f'e1-{case_index:02}-{index:02}'
                run_id = f'{prefix}-{label}-{variant}'
                pair = f'e1c{case_index}t{index}'
                rows.append({'runId': run_id, 'label': label, 'variant': variant,
                             'profile': case['profile'], 'rate': case['rate'], 'pair': pair,
                             'command': [sys.executable, 'bench/runner/run.py', '--variant', variant,
                                         '--profile', case['profile'], '--run-id', run_id,
                                         '--pair', pair, '--rate', str(case['rate'])]})
    return rows


def check_prefix(recorded, expected):
    if not recorded or len(recorded) > len(expected):
        raise ValueError('Expected a nonempty E1-only prefix')
    seen = set()
    for index, (row, target) in enumerate(zip(recorded, expected)):
        if row['runId'] in seen:
            raise ValueError('Duplicate run identity')
        seen.add(row['runId'])
        for key in ['runId', 'label', 'variant', 'command']:
            if row[key] != target[key]:
                raise ValueError('Recorded runs differ from frozen schedule: '+key)
        if row['status'] == 'incomplete':
            if index != len(recorded)-1:
                raise ValueError('Only the final controller entry may be incomplete')
        elif row['status'] != 'valid' or row.get('exitCode') != 0:
            raise ValueError('Failed trial requires investigation, not automatic replacement')
    return expected[len(recorded):]


def reconcile(directory, audit_path):
    directory = directory.resolve()
    source_path = directory/'manifest.json'
    original_hash = audit.digest(source_path)
    source = json.loads(source_path.read_text())
    if source['status'] != 'incomplete' or source['capacity'] or source['recoveryPairs']:
        raise ValueError('This recovery supports interrupted E1 collection only')
    plan = source['plan']
    if campaign.frozen_campaign(plan) != source['campaignGitSha']:
        raise ValueError('Campaign checkpoint changed')
    if audit.digest(ROOT/campaign.PLAN) != source['planSha256'] or json.loads((ROOT/campaign.PLAN).read_text()) != plan:
        raise ValueError('Frozen plan changed')
    expected = schedule(plan, directory.name)
    pending = check_prefix(source['runs'], expected)
    audited = json.loads(audit_path.read_text())
    if audited['status'] != 'evidence-verified' or audited['auditScriptSha256'] != audit.digest(ROOT/'scripts/audit-benchmark-evidence.py'):
        raise ValueError('Require successful audit from the current audited tool')
    by_id = {row['runId']: row for row in audited['runs']}
    ids = {row['runId'] for row in source['runs']}
    if len(by_id) != len(audited['runs']) or set(by_id) != ids:
        raise ValueError('Audit must cover each recorded trial exactly once')
    found = {p.name for p in directory.parent.glob(directory.name+'-e1-*') if p.is_dir()}
    if found != ids:
        raise ValueError('Unrecorded or missing run directories; manual investigation required')
    verified, gaps, pairs = [], [], []
    for item in source['runs']:
        path = directory.parent/item['runId']
        data = json.loads((path/'manifest.json').read_text())
        row = by_id[item['runId']]
        digest = audit.digest(path/'manifest.json')
        if row['auditStatus'] != 'verified' or row['measurementStatus'] != 'valid' or not row['databaseRechecked']:
            raise ValueError('Every inherited trial needs independent valid-data verification')
        if row['manifestSha256'] != digest or row['databaseVerification'] != data['databaseVerification']:
            raise ValueError('Run differs from audited evidence')
        audit.check_inventory(path, data)
        if 'manifestSha256' in item and item['manifestSha256'] != digest:
            raise ValueError('Run differs from controller reference')
        common = {k: data[k] for k in ['tools','hostIdSha256','fixtureSha256','schemaSha256','contractSha256','powerSource','powerSettings']}
        common['platform'] = {k:v for k,v in data['platform'].items() if k != 'hostLoad'}
        native = {'binaries': data['binaryHashes'], 'sqlite': data['sqlite']}
        if common != source['commonInvariants'] or native != source['variantInvariants'][item['variant']]:
            raise ValueError('Inherited run violates original campaign invariants')
        if item['status'] == 'incomplete':
            gaps.append({'runId': item['runId'], 'controllerStatus': 'incomplete',
                         'independentlyVerifiedRunStatus': 'valid', 'controllerExitCode': None,
                         'note': 'Run finished; controller completion record is absent. Cause unknown.'})
        verified.append(data)
    if len(verified) % 2:
        raise ValueError('Interrupted inside a pair; complete-pair continuation is required')
    for index in range(0, len(verified), 2):
        group = {m['variant']: m for m in verified[index:index+2]}
        a, b = group['A-typescript'], group['B-rust-equivalent']
        differences = campaign.pairs.match(a, b)
        pairs.append({'pair': a['pair'], 'A': a['runId'], 'B': b['runId'], 'nativeDifferences': differences})
    for entry in source['equalLoadPairs']:
        report = audit.local_file(directory, entry['report'])
        if audit.digest(report) != entry['sha256']:
            raise ValueError('Stored pair report changed')
        result = json.loads(report.read_text())
        for variant in ['A','B']:
            ref = result[variant]
            if ref['manifestSha256'] != by_id[ref['runId']]['manifestSha256']:
                raise ValueError('Pair report references different run evidence')
    if audit.digest(source_path) != original_hash:
        raise ValueError('Controller changed during reconciliation')
    return {'status': 'verified-partial-campaign', 'sourceCampaign': directory.name,
            'sourceManifestSha256': original_hash, 'originalControllerStatus': source['status'],
            'auditSha256': audit.digest(audit_path), 'reconcilerSha256': audit.digest(Path(__file__)),
            'campaignGitSha': source['campaignGitSha'], 'planSha256': source['planSha256'],
            'verifiedRuns': len(verified), 'matchedPairs': pairs, 'controllerGaps': gaps,
            'remainingEqualLoadTrials': pending, 'capacity': 'not-started', 'recovery': 'not-started',
            'maximumRemainingTrials': len(pending)+source['schedule']['maximumE2Trials']+source['schedule']['e3Trials'],
            'limitations': ['Original controller and run artifacts were not changed.',
                            'Independent verification does not recover an unrecorded process exit code.',
                            'Continuation must preserve settings, AC power and run order, rerun correctness preflight, and disclose the time gap.',
                            'This document does not execute trials or mark the campaign complete.']}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('campaign', type=Path)
    parser.add_argument('--audit', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    output = args.output.resolve()
    if output.exists() or output.is_relative_to(args.campaign.resolve()) or output.is_relative_to((ROOT/'results/raw').resolve()):
        parser.error('Use a new output outside immutable raw evidence')
    report = reconcile(args.campaign, args.audit)
    output.parent.mkdir(parents=True, exist_ok=True)
    with output.open('x') as target:
        json.dump(report, target, indent=2); target.write('\n')
