"""Evaluate predeclared capacity criteria without confusing rejection with loss."""
def evaluate(manifest, slo):
    if manifest['status'] != 'valid':
        return {'pass': False, 'classification': 'measurement-invalid', 'reasons': manifest['validity']['reasons']}
    summary = manifest['summary']; outcomes = summary['outcomes']
    total = sum(outcomes.values())
    successes = sum(outcomes.get(k,0) for k in ['POST:201','GET:200'])
    rate = successes/total if total else 0
    reasons = []
    if rate < slo['minimumHttpSuccessRate']: reasons.append('HTTP success rate below SLO')
    unexpected = sum(n for key,n in outcomes.items() if int(key.split(':')[1]) >= 500)
    if unexpected > slo['maximumUnexpected5xx']: reasons.append('Unexpected 5xx')
    unexpected_statuses=sum(n for key,n in outcomes.items() if key not in ['POST:201','GET:200','POST:429','GET:429','POST:0','GET:0'])
    if unexpected_statuses>slo['maximumUnexpectedStatuses']:reasons.append('Unexpected HTTP status')
    for key, threshold in [('POST:201',slo['postP95BelowMs']),('GET:200',slo['getP95BelowMs'])]:
        latency = summary['latencyByMethodStatus'].get(key)
        if latency is None or latency['p95Ms'] >= threshold: reasons.append(key+' latency SLO not met')
    peak = max(v['peakRssBytes'] for k,v in summary['samples'].items() if k.endswith(':service'))
    if peak > slo['maximumSampledServiceRssBytes']: reasons.append('Sampled RSS safety ceiling exceeded')
    db = manifest['databaseVerification']
    if db['acknowledgedEvents'] != db['acknowledgedExactMatches']: reasons.append('Acknowledged persistence mismatch')
    return {'pass': not reasons, 'classification': 'slo-pass' if not reasons else 'slo-fail',
            'httpSuccessRate': rate, 'unexpected5xx': unexpected, 'unexpectedStatuses':unexpected_statuses,'peakRssBytes': peak, 'reasons': reasons}
