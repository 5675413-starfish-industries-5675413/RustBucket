"""Independently reconcile a trusted scope pin, source tree and component files."""
import argparse
from collections import Counter
import hashlib
import json
import os
from pathlib import Path
import re


def require(condition, message):
    if not condition:
        raise ValueError(message)


def read(path):
    return json.loads(path.read_bytes())


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def walk_error(error):
    raise error


def inventory(root):
    omit = {'build', 'out', 'coverage', 'dist', 'target', 'node_modules', 'vendor'}
    extra = {'package.json', 'package-lock.json', 'pnpm-lock.yaml', 'yarn.lock',
             'npm-shrinkwrap.json', 'bun.lock'}
    sources, selected, skipped = set(), {}, set()
    for directory, directories, filenames in os.walk(root, onerror=walk_error):
        subdirs = set(directories)
        directories.clear()
        for name in sorted(subdirs) + filenames:
            path = Path(directory) / name
            rel = path.relative_to(root).as_posix()
            if (name.startswith('.') or path.is_symlink() or name == 'bun.lockb'
                    or name in subdirs and name in omit):
                skipped.add(rel)
            elif name in subdirs:
                directories.append(name)
            else:
                if re.search(r'\.[cm]?[jt]sx?$', name):
                    sources.add(rel)
                elif name not in extra:
                    continue
                require(path.is_file() and path.stat().st_size <= 4194304, rel)
                selected[rel] = dict(bytes=path.stat().st_size, sha256=sha(path))
    return sources, selected, skipped


def verify(project, out, pin):
    path = out / 'scope.json'
    require(not path.is_symlink() and path.is_file() and path.stat().st_size <= 16777216,
            'invalid scope index')
    require(sha(path) == pin, 'untrusted index')
    index = read(path)
    require(index['schema'] == 'rustbucket/repository-v1' and index['reviewRequired']
            and index['project'] == str(project), 'project mismatch')
    sources, selected, skipped = inventory(project)
    require(index['inventory'] == selected and sorted(skipped) == sorted(index['skipped']), 'inventory drift')
    parts = {row['id']: row for row in index['components']}
    require(len(parts) == len(index['components']) and all(re.fullmatch(r'part-\d+', k) for k in parts),
            'invalid component')
    # Check the two-level layout before opening any component artifacts.
    actual = {}
    for folder in [out, *(out / key for key in parts)]:
        require(not folder.is_symlink() and folder.is_dir(), 'invalid evidence directory')
        for f in folder.iterdir():
            require(not f.is_symlink(), 'linked evidence')
            if f == path or (folder == out and f.name in parts and f.is_dir()):
                continue
            name = f.relative_to(out).as_posix()
            require(name in index['artifacts'] and f.is_file() and f.stat().st_size <= 4194304,
                    'unexpected evidence')
            actual[name] = sha(f)
    require(actual == index['artifacts'], 'artifact drift')
    owners, analyses, counts = {}, {}, Counter()
    for key, row in parts.items():
        folder = out / key
        draft = read(folder / 'assessment.json')
        analysis = read(folder / 'analysis.json')
        analyses[key] = analysis
        paths = [v['file'] for v in analysis['sources']]
        require(paths == draft['sources'] and len(paths) == row['sources'] <= 500, 'source budget')
        inputs = paths + draft['manifests'] + draft['locks']
        require(len(inputs) == len(set(inputs)) <= 1000, 'file budget')
        require(sum(selected[p]['bytes'] for p in inputs) == row['bytes'] <= 16777216, 'byte budget')
        require(sum(n['ast'] for n in analysis['sources']) == row['ast'] <= 200000, 'syntax budget')
        for file in paths:
            require(file not in owners, 'duplicate owner')
            owners[file] = key
        if row['assessed']:
            report = read(folder / 'report.json')['report']
            require(not row['problems'] and report['config'] == draft, 'assessment draft')
            require(report['inventory'] == {p: selected[p]['sha256'] for p in inputs}, 'assessment hashes')
            findings = read(folder / 'decisions.template.json')['findings']
            require([f['id'] for f in findings] == [f['id'] for f in report['findings']]
                    and all(f['action'] == 'block' for f in findings), 'unblocked decision')
            counts['assessments'] += 1
        else:
            require(row['problems'] and not (folder / 'report.json').exists(), 'missing draft warning')
    require(set(owners) == sources, 'source coverage')
    consumers = {k: set() for k in parts}
    for key, analysis in analyses.items():
        links, dependencies = [], set()
        for node in analysis['sources']:
            require(all(f['action'] == 'block' for f in node['findings']), 'unblocked static finding')
            counts['findings'] += len(node['findings'])
            for edge in node['imports']:
                counts['imports'] += 1
                if edge['resolution'] != 'local':
                    require('target' not in edge, 'unexpected target')
                    continue
                target = edge['target']
                other = owners[target]
                if other != key:
                    links.append(dict(file=node['file'], line=edge['line'], column=edge['column'],
                                      target=target, component=other, action='block'))
                    dependencies.add(other)
                    consumers[other].add(key)
        require(links == analysis['links'] and sorted(dependencies) == parts[key]['dependencies'], 'links')
        counts['links'] += len(links)
    for key, row in parts.items():
        require(consumers[key] == set(row['consumers']), 'reverse dependencies')
    for cycle in index['cycles']:
        require(cycle['split'] == (len({owners[f] for f in cycle['files']}) > 1), 'cycle ownership')
    counts.update(sources=len(sources), components=len(parts), cycles=len(index['cycles']))
    for field in ['sources', 'components', 'cycles', 'findings', 'imports', 'links', 'assessments']:
        require(counts[field] == index['totals'][field], 'count mismatch ' + field)
    return dict(status='verified', pin=pin, **counts)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('project', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('pin')
    args = parser.parse_args()
    print(json.dumps(verify(args.project.resolve(), args.output.resolve(), args.pin)))
