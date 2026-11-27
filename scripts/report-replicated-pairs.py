"""Report explicitly selected matched trials; never promote pilots to a campaign."""
import argparse
import csv
import importlib.util
import json
import os
import statistics
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('pairs', ROOT/'bench/report/pair.py')
pairs = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pairs)
r = pairs.summaries.r


def validate_trials(manifests):
    if not manifests:
        raise ValueError('At least one matched pair is required')
    identities, pair_ids, intervals = set(), set(), []
    common_keys = ['profile', 'scope', 'experiment', 'fixtureSha256', 'contractSha256',
                   'schemaSha256', 'hostIdSha256', 'tools', 'runnerFiles',
                   'powerSettings', 'powerSource', 'cpuModel', 'initialDatabase']
    reference, native = None, {}
    for a, b in manifests:
        pairs.match(a, b)
        if a['pair'] in pair_ids:
            raise ValueError('Repeated pair identifier; trials must be independent')
        pair_ids.add(a['pair'])
        for m in [a, b]:
            if m['runId'] in identities:
                raise ValueError('Repeated run identity')
            identities.add(m['runId'])
            if m['status'] != 'valid' or m['validity'] != {'checksPassed': True, 'reasons': []}:
                raise ValueError('Invalid measurement cannot enter a replicated comparison')
            common = {k: m.get(k) for k in common_keys}
            common['platform'] = {k: v for k, v in m['platform'].items() if k != 'hostLoad'}
            # Service command/PID/port metadata can differ; only the effective
            # environment and absence of fault hooks are comparative controls.
            common['service'] = {k: m['service'][k] for k in ['environment', 'faultHooks']}
            if reference is None:
                reference = common
            if common != reference:
                raise ValueError('Cross-trial environment, profile or recorder mismatch')
            build = {k: m[k] for k in ['gitSha', 'binaryHashes', 'sqlite']}
            if native.setdefault(m['variant'], build) != build:
                raise ValueError('Variant build changed across trials')
            start, end = [datetime.fromisoformat(m[k]) for k in ['startedUtc', 'finishedUtc']]
            if end <= start:
                raise ValueError('Invalid trial time interval')
            intervals.append((start, end))
    intervals.sort()
    if any(left[1] > right[0] for left, right in zip(intervals, intervals[1:])):
        raise ValueError('Trials overlap in time')
    return reference


def trial_row(report, variant, pair_id):
    s = report['summary']; samples = s['samples']; service = samples['measure:service']
    outcomes = s['outcomes']; n = s['startedRequests']
    row = {'pair': pair_id, 'variant': variant, 'runId': report['runId'],
           'manifestSha256': report['manifestSha256'], 'startedUtc': report['startedUtc'],
           'requests': n, 'successfulEventsPerSecond': s['successfulEventsPerSecond'],
           'successfulGetRequestsPerSecond': s['successfulGetRequestsPerSecond'],
           'idleRssMiB': samples['idle:service']['medianRssBytes']/2**20,
           'steadyRssMiB': service['medianRssBytes']/2**20,
           'peakRssMiB': service['peakRssBytes']/2**20,
           'serviceCores': service['coresEquivalent'],
           'generatorCores': samples['measure:generator']['coresEquivalent'],
           'nonSuccessPercent': 100*sum(v for k,v in outcomes.items() if k not in ['POST:201','GET:200'])/n,
           'rejections': sum(v for k,v in outcomes.items() if k.endswith(':429')),
           'timeoutsOrNetworkErrors': sum(v for k,v in outcomes.items() if k.endswith(':0')),
           'unexpected5xx': sum(v for k,v in outcomes.items() if int(k.split(':')[1]) >= 500),
           'droppedIterations': sum(p['droppedIterations'] for p in report['phases'] if p['phase']=='measure')}
    for method, status in [('POST', 201), ('GET', 200)]:
        latency = s['latencyByMethodStatus'].get(f'{method}:{status}', {})
        for percentile in ['p50Ms', 'p95Ms', 'p99Ms']:
            row[method.lower()+percentile[0].upper()+percentile[1:]] = latency.get(percentile)
    return row


def aggregate(rows):
    metrics = [key for key, value in rows[0].items() if isinstance(value, (int, float)) or value is None]
    result = {}
    for variant in ['A', 'B']:
        result[variant] = {}
        for key in metrics:
            values = [row[key] for row in rows if row['variant'] == variant and row[key] is not None]
            result[variant][key] = {'n': len(values), 'median': statistics.median(values) if values else None,
                                    'min': min(values) if values else None, 'max': max(values) if values else None}
    return result


def render(report, output):
    os.environ.setdefault('MPLCONFIGDIR', str(ROOT/'work/matplotlib'))
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    rows = report['trials']; count = report['independentPairs']
    fig, axes = plt.subplots(2, 3, figsize=(13, 8), layout='constrained')
    metrics = [('steadyRssMiB', 'Steady process RSS', 'MiB'),
               ('successfulEventsPerSecond', 'Committed event throughput', 'events/s'),
               ('serviceCores', 'Process CPU', 'cores equivalent'),
               ('nonSuccessPercent', 'All non-success HTTP outcomes', '% of measured requests'),
               ('postP95Ms', 'Successful POST p95', 'ms'),
               ('getP95Ms', 'Successful GET p95', 'ms')]
    for ax, (key, title, unit) in zip(axes.flat, metrics):
        for index, (variant, color) in enumerate([('A', '#326c9c'), ('B', '#ac552d')]):
            values = [x[key] for x in rows if x['variant'] == variant and x[key] is not None]
            if values:
                offsets = [0 if len(values)==1 else -.13+.26*i/(len(values)-1) for i in range(len(values))]
                ax.scatter([index+x for x in offsets], values, color=color, zorder=3, clip_on=False)
                ax.hlines(statistics.median(values), index-.22, index+.22, color=color, linewidth=2)
        ax.set(title=title, ylabel=unit, xticks=[0,1], xticklabels=['TypeScript A','Rust B'], xlim=(-.5,1.5))
        maximum = max((row[key] for row in rows if row[key] is not None), default=0)
        ax.set_ylim(bottom=0, top=maximum*1.2 if maximum > 0 else 1)
        ax.spines[['top','right']].set_visible(False)
    p = report['profile']
    fig.suptitle(f"{report['scope']} · {p['name']} · {p['rate']} offered requests/s\n"
                 f"{count} independent pairs · {p['measureSeconds']}s measurement per trial", fontsize=13)
    environment = report['environment']
    dates = sorted({row['startedUtc'][:10] for row in rows})
    native_differences = any(x['onlyA'] or x['onlyB'] for pair in report['verifiedPairs'] for x in pair['nativeDifferences'])
    native_note = 'SQLite compile flags differ.' if native_differences else 'SQLite settings checked.'
    fig.supxlabel('Each dot is one trial; horizontal marks are medians. No pooled-request confidence intervals.\n'
                  f"{environment['platform']['os']} · host {environment['hostIdSha256'][:8]} · UTC {', '.join(dates)}\n"
                  f'Uncontrolled thermals/load; {native_note}\n'
                  'Selected pairs do not establish full campaign acceptance or a migration recommendation.', fontsize=10)
    for extension in ['png','svg']:
        fig.savefig(output/('replicated-summary.'+extension), dpi=160)
    plt.close(fig)
    svg = output/'replicated-summary.svg'
    svg.write_text('\n'.join(line.rstrip() for line in svg.read_text().splitlines())+'\n')
    return matplotlib.__version__


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--pair', nargs=2, action='append', required=True, metavar=('A_DIR','B_DIR'))
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    directories = [[Path(p).resolve() for p in group] for group in args.pair]
    output = args.output.resolve()
    if output.exists() or any(output.is_relative_to(d) for group in directories for d in group):
        parser.error('Use a new output directory outside immutable input runs')
    manifests = [[json.loads((p/'manifest.json').read_text()) for p in group] for group in directories]
    common = validate_trials(manifests)
    verified = [pairs.review(*group) for group in directories]
    rows = [trial_row(pair[v], v, pair['pair']) for pair in verified for v in ['A','B']]
    report = {'status': 'verified-exploratory-pair-set', 'scope': common['scope'],
              'profile': common['profile'], 'environment': common, 'independentPairs': len(verified),
              'fullCampaignAcceptance': 'not-assessed', 'trials': rows,
              'perTrialStatistics': aggregate(rows), 'verifiedPairs': verified,
              'limitations': ['Selected pairs are not proof of campaign completeness.',
                              'Range and median describe independent trials; no significance claim.',
                              'Successful latency must be read alongside failures, drops and request counts.']}
    output.mkdir(parents=True, exist_ok=False)
    r.atomic(output/'report.json', report)
    with (output/'trials.csv').open('w', newline='') as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0])); writer.writeheader(); writer.writerows(rows)
    version = render(report, output)
    r.atomic(output/'provenance.json', {'scriptSha256': r.digest(Path(__file__)),
                                      'matplotlib': version,
                                      'artifacts': {p.name: r.digest(p) for p in sorted(output.iterdir())}})


if __name__ == '__main__':
    main()
