"""Recompute summaries from immutable raw ledgers/samples; reject tampering."""
import csv
import importlib.util
import json
import sys
from pathlib import Path

spec=importlib.util.spec_from_file_location('runner',Path(__file__).resolve().parents[1]/'runner/run.py')
r=importlib.util.module_from_spec(spec);spec.loader.exec_module(r)


def review(directory):
    directory=Path(directory)
    manifest=json.loads((directory/'manifest.json').read_text())
    for name,expected in manifest['artifacts'].items():
        if r.digest(directory/name)!=expected:
            raise RuntimeError('Artifact changed: '+name)
    if manifest['status']!='valid':
        return {'runId':manifest['runId'],'status':'invalid','reasons':manifest['validity']['reasons']}
    records=[]
    for phase in ['warmup','measure']:
        records.extend(x for x in (json.loads(line) for line in (directory/(phase+'-requests.ndjson')).read_text().splitlines()) if x.get('kind')!='schedulerBoundary')
    if any(x.get('ledgerVersion') in (2, 3) for x in records):
        if r.digest(r.ROOT/'bench/datasets/fixtures.json') != manifest['fixtureSha256']:
            raise RuntimeError('Fixture changed; cannot reconstruct request ledger')
        records = r.expand_records(records, manifest['profile'], manifest['pair'])
    with (directory/'process-samples.csv').open() as f:
        samples=list(csv.DictReader(f))
    for sample in samples:
        for field in list(sample):
            if field not in ['phase','role']:
                sample[field]=float(sample[field])
    report=r.summarize(records,samples,manifest['profile'])
    if report!=manifest['summary']:
        raise RuntimeError('Summary differs from raw data')
    verified=r.inspect_db(directory/'events.db',records,manifest['profile']['seedRows'])
    if json.loads(json.dumps(verified))!=manifest['databaseVerification']:
        raise RuntimeError('Persisted database differs from recorded verification')
    return {'runId':manifest['runId'],'status':'valid','scope':manifest['scope'],'gitSha':manifest['gitSha'],
            'startedUtc':manifest['startedUtc'],'finishedUtc':manifest['finishedUtc'],'platform':manifest['platform'],'caveats':manifest['caveats'],
            'profile':manifest['profile'],'fixtureSha256':manifest['fixtureSha256'],'requestSequenceSha256':manifest['requestSequenceSha256'],
            'initialDatabaseSha256':manifest['initialDatabase']['sha256'],'summary':report,'phases':[{k:v for k,v in p.items() if k!='command'} for p in manifest['phases']],
            'databaseVerification':manifest['databaseVerification'],'manifestSha256':r.digest(directory/'manifest.json')}


if __name__=='__main__':
    if len(sys.argv)<2:
        raise SystemExit('Usage: summarize.py results/raw/RUN [results/raw/RUN ...]')
    print(json.dumps([review(path) for path in sys.argv[1:]],indent=2))
