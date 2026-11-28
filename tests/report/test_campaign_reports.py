"""Synthetic checks for campaign completeness, censoring and boundary accounting."""
import copy
import csv
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

ROOT=Path(__file__).resolve().parents[2]
def module(name,path):
    spec=importlib.util.spec_from_file_location(name,ROOT/path);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
cap=module('capacity_campaign_report','scripts/report-capacity-campaign.py')
rec=module('recovery_campaign_report','scripts/report-recovery-campaign.py')


class CapacityDecisionTests(unittest.TestCase):
    plan={'capacity':{'rates':[500,750,1000,1250],'confirmationTrials':5}}
    def rows(self):
        rows=[]
        def add(label,variant,rate,classification):
            rows.append(dict(runId='synthetic-'+label+'-'+variant,label=label,variant=variant,
                             offeredRequestsPerSecond=rate,classification=classification))
        for rate,variant,status in [(500,'typescript','slo-pass'),(500,'rust','slo-pass'),
                                    (750,'rust','measurement-invalid'),(750,'typescript','slo-pass'),
                                    (1000,'typescript','slo-fail')]:
            add(f'e2-search-{rate}',variant,rate,status)
        for i in range(2,6):
            for variant in (['typescript','rust'] if i%2 else ['rust','typescript']):
                add(f'e2-confirm-{i:02}',variant,750 if variant=='typescript' else 500,'slo-pass')
        return rows

    def test_invalid_stop_is_not_a_service_ceiling(self):
        result=cap.decisions(self.rows(),self.plan)
        self.assertEqual(result['rust']['confirmedTestedRate'],500)
        self.assertEqual(result['rust']['stopClassification'],'measurement-invalid')
        self.assertFalse(result['rust']['exactCapacityCeilingEstablished'])
        self.assertEqual(result['typescript']['confirmedTestedRate'],750)
        self.assertFalse(result['typescript']['exactCapacityCeilingEstablished'])

    def test_failed_confirmation_does_not_select_a_fallback(self):
        rows=self.rows();rows[-2]['classification']='slo-fail'
        result=cap.decisions(rows,self.plan)
        self.assertFalse(result['typescript']['confirmed'])
        self.assertIsNone(result['typescript']['confirmedTestedRate'])
        self.assertEqual(result['typescript']['candidateRate'],750)

    def test_rejects_missing_extra_and_reordered_trials(self):
        rows=self.rows()
        for changed in [rows[:-1],rows+[copy.deepcopy(rows[-1])],[rows[1],rows[0],*rows[2:]]]:
            with self.subTest(changed=len(changed)),self.assertRaises(ValueError):
                cap.decisions(changed,self.plan)

    def test_rejects_confirmation_at_a_different_rate(self):
        rows=self.rows();rows[-1]['offeredRequestsPerSecond']=750
        with self.assertRaises(ValueError):cap.decisions(rows,self.plan)


class RecoveryReportTests(unittest.TestCase):
    def test_stopped_or_incomplete_collection_cannot_be_called_complete(self):
        with tempfile.TemporaryDirectory() as temp:
            p=Path(temp)
            for status in ['stopped','incomplete']:
                (p/'manifest.json').write_text(json.dumps({'status':status}))
                with self.assertRaisesRegex(ValueError,'stopped/incomplete'):rec.select(p)
            (p/'manifest.json').write_text(json.dumps({'status':'collection-complete-pending-independent-review',
                                                     'plan':{'repetitions':5},'runs':[],'recoveryPairs':[]}))
            with self.assertRaisesRegex(ValueError,'Missing'):rec.select(p)

    def test_unsafe_run_reference_is_rejected_before_opening_raw_data(self):
        with tempfile.TemporaryDirectory() as temp:
            p=Path(temp)
            rows=[{'runId':'..','variant':v} for _ in range(5) for v in ['typescript','rust']]
            (p/'manifest.json').write_text(json.dumps({'status':'collection-complete-pending-independent-review',
                'plan':{'repetitions':5},'runs':rows,'recoveryPairs':[{}]*5}))
            with self.assertRaisesRegex(ValueError,'Unsafe'):rec.select(p)

    def make_timeline(self,directory):
        records=[dict(startMs=1000,scenarioOffsetMs=0,method='POST',status=201,accepted=10),
                 dict(startMs=1500,scenarioOffsetMs=500,method='GET',status=200,accepted=None),
                 dict(startMs=11000,scenarioOffsetMs=10000,method='POST',status=201,accepted=10)]
        (directory/'measure-requests.ndjson').write_text('\n'.join(json.dumps(x) for x in records)+'\n')
        with (directory/'process-samples.csv').open('w',newline='') as f:
            w=csv.DictWriter(f,fieldnames=['phase','role','wallTimeSeconds','rssBytes']);w.writeheader()
            for time in [1.1,6.1]:w.writerow(dict(phase='measure',role='service',wallTimeSeconds=time,rssBytes=1048576))
        manifest={'runId':'synthetic','profile':{'measureSeconds':10,'recoveryBinSeconds':5}}
        assessment={'bins':[dict(startSeconds=t,rejected=0,failed=0,postP95Ms=5,getP95Ms=4,tailPass=False) for t in [0,5]]}
        return manifest,assessment

    def test_endpoint_request_is_explicitly_counted_outside_timeline(self):
        with tempfile.TemporaryDirectory() as temp:
            p=Path(temp);m,a=self.make_timeline(p)
            rows,outside=rec.timeline(p,m,a,'A','p1')
            self.assertEqual(outside,1)
            self.assertEqual(sum(x['requests'] for x in rows)+outside,3)
            self.assertEqual(rows[0]['committedEventsPerSecond'],2)
            self.assertEqual(rows[1]['committedEventsPerSecond'],0)

    def test_missing_samples_and_inconsistent_clock_origins_fail(self):
        with tempfile.TemporaryDirectory() as temp:
            p=Path(temp);m,a=self.make_timeline(p)
            samples=(p/'process-samples.csv').read_text().splitlines()
            (p/'process-samples.csv').write_text('\n'.join(samples[:2])+'\n')
            with self.assertRaisesRegex(ValueError,'Missing service samples'):rec.timeline(p,m,a,'A','p1')
            m,a=self.make_timeline(p)
            records=[json.loads(x) for x in (p/'measure-requests.ndjson').read_text().splitlines()]
            records[-1]['startMs']+=1
            (p/'measure-requests.ndjson').write_text('\n'.join(json.dumps(x) for x in records)+'\n')
            with self.assertRaisesRegex(ValueError,'Inconsistent scenario'):rec.timeline(p,m,a,'A','p1')


if __name__=='__main__':unittest.main(verbosity=2)
