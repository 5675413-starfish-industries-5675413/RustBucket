"""Independent check of the four economic scenarios against receipts and live counters."""
import hashlib
import json
import math
import re
import sqlite3
import sys
from pathlib import Path

if not __debug__:
    raise RuntimeError("Assertions required")

root, window, prices, result = map(Path, sys.argv[1:5])
study_pin, review_pin, *approval_args = sys.argv[5:]
day = 86400000


def checked(path, pin):
    data = path.read_bytes()
    assert hashlib.sha256(data).hexdigest() == pin, path.name
    return json.loads(data)


def near(x, y):
    if y is None:
        assert x is None
    else:
        assert math.isclose(x, y, rel_tol=1e-12, abs_tol=1e-15)


def lower(job, mode, baseline):
    values = []
    for phase, size in [('train', 10), ('validate', 20)]:
        rows = {(r['slot']['block'], r['slot']['mode']): r['ns'] for r in job[phase]}
        pairs = sorted(rows[i, baseline] - rows[i, mode] for i in range(size))
        values.append(pairs[math.ceil(size / 4) - 1])
    return min(values)


study = checked(root / 'study.json', study_pin)
assert study['schema'] == 'rustbucket/study-v1' and study['mode'] in ('controlled', 'rehearse')
out = checked(result, review_pin)
assert out['study'] == study_pin and out['schema'] == 'rustbucket/production-review-v1'
key = out['key']
assert key in ('sql', 'typedoc')
receipt = study['receipts'][key]
data = checked(root / key / 'evidence.json', receipt)
capture = checked(window / 'capture.json', out['capturePin'])
session = checked(window / 'session.json', out['sessionPin'])
assert capture['schema'] == 'rustbucket/capture-v1' and session['schema'] == 'rustbucket/session-v1'
assert capture['session'] == out['sessionPin'] and session['host'] == capture['host']
jobs = [j['spec']['id'] for j in data['jobs']]
assert jobs and session['jobs'] == jobs == [c['job'] for c in capture['counts']]
assert session['receipt'] == capture['receipt'] == receipt
duration = capture['durationMs']
assert 0 < duration <= 90 * day and session['start'] == capture['ended'] - duration
controlled = study['mode'] == 'controlled'
assert data['controls']['dedicated'] is controlled
assert capture['kind'] == session['kind'] == ('production' if controlled else 'rehearsal')
if controlled:
    # The operator supplies this pin separately from the report and the counter store.
    assert len(approval_args) == 2, 'production audit requires PLAN and PLAN_PIN'
    path, pin = approval_args
    assert out['approval'] == pin
    plan = checked(Path(path), pin)
    assert set(plan) == {'schema', 'key', 'study', 'target', 'pricing', 'mapping',
                         'consent', 'earliestMs', 'latestMs'}
    assert plan['schema'] == 'rustbucket/approval-v1'
    assert plan['key'] == key and plan['study'] == study_pin
    assert plan['target'] == data['controls']['target'] == study['before']['reading']['target']
    assert plan['pricing'] == out['costPin']
    assert set(plan['mapping']) == set(jobs)
    refs = [plan['consent'], plan['pricing'], *plan['mapping'].values()]
    assert all(isinstance(v, str) and re.fullmatch('[0-9a-f]{64}', v) and len(set(v)) > 1 for v in refs)
    assert len(set(refs)) == len(refs)
    begin, end = plan['earliestMs'], plan['latestMs']
    assert type(begin) is int and type(end) is int and 0 < begin < end <= 2**53 - 1
    assert begin <= session['start'] <= end - 7 * day and end - begin <= 90 * day
    assert capture['ended'] <= end
    auth = json.loads((window / 'authorization.json').read_bytes())
    assert auth == dict(approval=out['approval'], session=out['sessionPin'])
else:
    assert not approval_args and out['approval'] is None
db = sqlite3.connect((window / 'counts.sqlite').resolve().as_uri() + '?mode=ro', uri=True)
db.execute('pragma trusted_schema=off')
assert db.execute('pragma integrity_check').fetchall() == [('ok',)]
assert db.execute('select * from state').fetchall() == [(out['sessionPin'], 1)]
assert db.execute('select * from counts order by rowid').fetchall() == [
    (c['job'], 0, c['ok'], c['failed'], c['totalMs']) for c in capture['counts']]
db.close()
policy = checked(prices, out['costPin'])
assumptions = dict(base={}, fixedCompute={'realizableFraction': 0},
                   halfVolume={'volumeFloor': policy['volumeFloor'] / 2},
                   doubleLabor={'engineeringUsdPerHour': policy['engineeringUsdPerHour'] * 2})
assert set(assumptions) == set(out['scenarios'])
selections = {}
for scenario, change in assumptions.items():
    p = policy | change
    report = out['scenarios'][scenario]
    assert report['receipt'] == receipt and report['kind'] == capture['kind']
    assert report['days'] == p['days'] and report['asOf'] >= capture['ended']
    assert report['asOf'] == out['scenarios']['base']['asOf']
    decisions = {}
    for job, count, decision in zip(data['jobs'], capture['counts'], report['jobs'], strict=True):
        name = job['spec']['id']
        assert name == count['job'] == decision['job']
        ok, failed = count['ok'], count['failed']
        mean = count['totalMs'] / (ok + failed) if ok + failed else None
        assert decision['observed'] == dict(ok=ok, failed=failed, meanMs=mean, windowMs=duration)
        volume = None
        if controlled and duration >= 7 * day:
            volume = math.floor(ok * day / duration * p['days'] * p['volumeFloor'])
        assert decision['projected'] == volume
        near(decision['perDay'], None if volume is None else ok * day / duration)
        reasons = set()
        if not controlled:
            reasons.update(['rehearsal', 'uncontrolled'])
            if not p['representative']:
                reasons.add('coverage-unconfirmed')
            if not p['outputsReviewed']:
                reasons.add('outputs-unreviewed')
        if duration < 7 * day:
            reasons.add('short-window')
        if report['asOf'] - capture['ended'] > 30 * day:
            reasons.add('stale-window')
        if failed:
            reasons.add('failed-invocations')
        if ok < 30:
            reasons.add('sparse')
        bounds = [job[k]['evidence']['costs']['original']['medianNs'] for k in ('lock', 'decision')]
        if mean is not None and not min(bounds) / 2 <= mean * 1e6 <= max(bounds) * 2:
            reasons.add('duration-mismatch')
        selected = job['decision']['selected']
        assert decision['candidate'] == selected
        if selected == 'original':
            reasons.add('no-qualified-change')
        elapsed = data['controls']['elapsedNs']
        assert decision['qualificationNs'] == elapsed and not decision['estimatedQualificationFloor']

        def charge(mode):
            c = p['js' if mode == 'js' else 'native']
            rate = p['engineeringUsdPerHour']
            labor = sum(c[k] for k in ('implementationHours', 'reviewHours', 'rolloutHours')) * rate
            recurring = (c['maintenanceHoursPerMonth'] * rate + c['monthlyUsd']) * p['days'] / 30
            compute = elapsed / 3.6e12 * p['computeUsdPerHour']
            return dict(engineeringUsd=labor, maintenanceUsd=recurring, qualificationUsd=compute,
                        oneTimeUsd=c['oneTimeUsd'], totalUsd=labor + recurring + c['oneTimeUsd'] + compute)

        options = decision['options']
        assert set(options) == set(job['spec']['modes']) - {'off', 'original'}
        for mode, opt in options.items():
            for field, amount in charge(mode).items():
                near(opt['cost'][field], amount)
            eligible = all(job[k]['evidence']['costs'][mode]['eligible'] for k in ('lock', 'decision'))
            assert opt['eligible'] is eligible and (selected != mode or eligible)
            for reference, field in [('original', 'vsOriginal'), ('js', 'vsJs')]:
                row = opt[field]
                if reference == 'js' and ('js' not in options or mode == 'js'):
                    assert row is None
                    continue
                ns = lower(job, mode, reference)
                unit = ns / 3.6e12 * p['computeUsdPerHour'] * p['realizableFraction']
                extra = charge(mode)['totalUsd'] - (charge('js')['totalUsd'] if reference == 'js' else 0)
                gross = None if volume is None else volume * unit
                net = None if volume is None else gross - extra
                near(row['unitUsd'], unit)
                near(row['extraCostUsd'], extra)
                near(row['grossUsd'], gross)
                near(row['netUsd'], net)
                assert row['savedNs'] == ns
                ratio = max(0, extra / unit) if unit > 0 else math.inf
                assert row['breakEvenRuns'] == (math.ceil(ratio) if ratio <= 2**53 - 1 else None)
                if selected == mode and volume is not None:
                    if reference == 'original' and net <= 0:
                        reasons.add('cost-not-recovered')
                    if reference == 'js' and (net <= 0 or ns <= 0):
                        reasons.add('insufficient-increment-over-js')
        assert reasons == set(decision['blockers'])
        assert decision['selected'] == ('original' if reasons else selected)
        decisions[name] = decision['selected']
    selections[scenario] = decisions
print(json.dumps(dict(key=key, kind=capture['kind'], decisions=selections)))
