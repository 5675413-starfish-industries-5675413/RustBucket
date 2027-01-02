"""Reconcile a reviewed plan independently against a pinned scope graph."""
from collections import defaultdict
from pathlib import Path
import argparse
import hashlib
import json


def require(condition, message):
    if not condition:
        raise ValueError(message)


def pinned(path, pin):
    data = path.read_bytes()
    require(hashlib.sha256(data).hexdigest() == pin, 'digest mismatch')
    return json.loads(data)


def closure(start, graph):
    seen, pending = {start}, [start]
    while pending:
        for node in graph[pending.pop()]:
            if node not in seen:
                seen.add(node)
                pending.append(node)
    return seen


def verify(folder, pin):
    plan = pinned(folder / 'plan.json', pin)
    require(plan['schema'] == 'rustbucket/sequence-v1' and plan['reviewRequired'], 'unexpected plan')
    scopes = Path(plan['scopes'])
    index = pinned(scopes / 'scope.json', plan['scopePin'])
    require(index['project'] == plan['project'], 'project mismatch')
    parts = {p['id']: p for p in index['components']}
    graph = {k: set(p['dependencies']) for k, p in parts.items()}
    reverse = defaultdict(set)
    for key, dependencies in graph.items():
        for dep in dependencies:
            reverse[dep].add(key)
    units = {u['id']: u for u in plan['units']}
    require(len(units) == len(plan['units']), 'duplicate unit')
    waves = plan['waves']
    require(sorted(u for wave in waves for u in wave) == sorted(units), 'wave coverage')
    require(plan['rollback'] == [wave[::-1] for wave in reversed(waves)], 'rollback order')
    owner = {}
    for i, wave in enumerate(waves, 1):
        for key in wave:
            unit = units[key]
            members = set(unit['members'])
            require(unit['wave'] == i and len(members) == len(unit['members']) > 0, 'unit mismatch')
            if len(members) > 1:
                start = min(members)
                for edges in (graph, reverse):
                    local = {k: edges[k] & members for k in members}
                    require(closure(start, local) == members, 'unrelated cycle members')
            for part in members:
                require(part not in owner, 'duplicate owner')
                owner[part] = key
    require(owner.keys() == graph.keys(), 'missing component')
    for key, unit in units.items():
        deps = {owner[d] for c in unit['members'] for d in graph[c]} - {key}
        require(sorted(deps) == unit['dependencies'], 'lost dependency')
        require(1 + max((units[d]['wave'] for d in deps), default=0) == unit['wave'], 'wrong wave')
    require([c['id'] for c in plan['checks']] == list(parts), 'check coverage')
    for check in plan['checks']:
        part = parts[check['id']]
        name = part['id'] + '/assessment.json'
        config = pinned(scopes / name, index['artifacts'][name])
        commands = [dict(stage=c['stage'], kind=c['kind'], argv=c['command'] or None)
                    for c in config['checks']]
        require(check['commands'] == commands and check['tests'] == part['testFiles']
                and check['problems'] == part['problems'], 'check drift')
    def identity(c):
        return c['component'], c['file'], c['name'], c['kind']
    candidates = plan['candidates']
    require(sorted(map(identity, candidates)) == sorted(map(identity, index['candidates'])), 'candidate drift')
    seen = set()
    for rank, candidate in enumerate(candidates, 1):
        key = owner[candidate['component']]
        unit = units[key]
        require(candidate['rank'] == rank and candidate['unit'] == key and candidate['wave'] == unit['wave']
                and candidate['action'] == 'review', 'candidate order')
        if key not in seen:
            seen.add(key)
            affected = closure(candidate['component'], reverse)
            steps = unit['verify']['checkOrder']
            require(sorted(steps) == sorted(affected), 'affected checks')
            serial = [units[owner[p]]['wave'] for p in steps]
            require(serial == sorted(serial), 'check order')
    return dict(status='verified', components=len(parts), waves=len(waves), units=len(units),
                grouped=sum(len(u['members']) > 1 for u in units.values()), candidates=len(candidates))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path)
    parser.add_argument('pin')
    args = parser.parse_args()
    print(json.dumps(verify(args.folder, args.pin)))
