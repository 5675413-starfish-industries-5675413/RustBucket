"""Render a verified exploratory pair; n=1 is explicit, never a capacity claim."""
import argparse
import csv
import importlib.util
import json
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
os.environ.setdefault('MPLCONFIGDIR', str(ROOT / 'work/matplotlib'))
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt

spec = importlib.util.spec_from_file_location('pairs', Path(__file__).with_name('pair.py'))
pairs = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pairs)


def render(a, b, output):
    report = pairs.review(a, b)
    output.mkdir(parents=True, exist_ok=False)
    labels, colors = ['TypeScript A', 'Rust B'], ['#326c9c', '#ac552d']
    summaries = [report[v]['summary'] for v in ['A', 'B']]
    profile = report['A']['profile']
    fig, axes = plt.subplots(2, 2, figsize=(11, 8), layout='constrained')
    fig.suptitle(f"Exploratory {profile['name']} pair · {profile['rate']} offered requests/s\n"
                 f"{profile['measureSeconds']}s measurement · one trial per implementation", fontsize=15)
    metrics = [
        ('Median process RSS', 'MiB', [s['samples']['measure:service']['medianRssBytes']/2**20 for s in summaries]),
        ('Committed event throughput', 'events/s', [s['successfulEventsPerSecond'] for s in summaries]),
        ('Process CPU', 'cores equivalent', [s['samples']['measure:service']['coresEquivalent'] for s in summaries]),
        ('Non-success HTTP outcomes', '% of measured requests',
         [100*sum(v for k,v in s['outcomes'].items() if k not in ['POST:201','GET:200'])/s['startedRequests'] for s in summaries])]
    for ax, (title, unit, values) in zip(axes.flat, metrics):
        bars = ax.bar(labels, values, color=colors, width=.55)
        ax.set(title=title, ylabel=unit, ylim=(0, max(values)*1.25 if max(values)>0 else 1))
        ax.bar_label(bars, fmt='%.3g', padding=5)
        ax.spines[['top','right']].set_visible(False)
    fig.supxlabel('macOS ARM64 local pilot; uncontrolled thermals/load; SQLite compile flags differ.\n'
                  'No replication uncertainty or sustainable-capacity conclusion is available.', fontsize=10)
    for extension in ['png', 'svg']:
        fig.savefig(output / ('pair-summary.'+extension), dpi=160)
    plt.close(fig)

    fig, axes = plt.subplots(2, 1, figsize=(11, 7), sharex=True, layout='constrained')
    for directory, label, color, ax in zip([a,b], labels, colors, axes):
        with (directory / 'process-samples.csv').open() as f:
            samples = [x for x in csv.DictReader(f) if x['role']=='service']
        ax.plot([float(x['offset']) for x in samples], [float(x['rssBytes'])/2**20 for x in samples], color=color)
        manifest = json.loads((directory / 'manifest.json').read_text())
        for phase in ['idle', 'warmup', 'measure', 'cooldown']:
            bounds = manifest['phaseOffsetsSeconds'][phase]
            ax.axvspan(bounds['start'],bounds['end'],alpha=.07 if phase=='measure' else .03,color='black')
            ax.text((bounds['start']+bounds['end'])/2,.95,phase,ha='center',va='top',transform=ax.get_xaxis_transform(),fontsize=9)
        ax.set(title=label, ylabel='process RSS (MiB)', ylim=(0,None))
        ax.spines[['top','right']].set_visible(False)
    axes[-1].set_xlabel('Seconds since sampler start (separate sequential runs)')
    fig.suptitle('Exploratory RSS timeline · sampled every 200 ms · n=1 per implementation')
    for extension in ['png', 'svg']:
        fig.savefig(output / ('rss-timeline.'+extension), dpi=160)
    plt.close(fig)
    pairs.summaries.r.atomic(output / 'verified-pair.json', report)
    for svg in output.glob('*.svg'):
        svg.write_text('\n'.join(line.rstrip() for line in svg.read_text().splitlines())+'\n')
    pairs.summaries.r.atomic(output / 'provenance.json', {
        'scope': report['scope'], 'matplotlib': matplotlib.__version__,
        'sourceSha256': pairs.summaries.r.digest(Path(__file__)),
        'inputs': {v: report[v]['manifestSha256'] for v in ['A','B']},
        'artifacts': {p.name: pairs.summaries.r.digest(p) for p in output.iterdir() if p.is_file()}})


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('a', type=Path)
    parser.add_argument('b', type=Path)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    render(args.a, args.b, args.output)
