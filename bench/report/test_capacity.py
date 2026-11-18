import copy
import importlib.util
import json
import unittest
from pathlib import Path

ROOT=Path(__file__).resolve().parents[2]
spec=importlib.util.spec_from_file_location('capacity',Path(__file__).with_name('capacity.py'))
c=importlib.util.module_from_spec(spec);spec.loader.exec_module(c)
plan=json.loads((ROOT/'bench/experiments/mac-exploratory-v1.json').read_text())

class CapacityTests(unittest.TestCase):
    def manifest(self):
        return {'status':'valid','summary':{'outcomes':{'POST:201':79,'GET:200':20,'POST:429':1},
                'latencyByMethodStatus':{'POST:201':{'p95Ms':20},'GET:200':{'p95Ms':10}},
                'samples':{'measure:service':{'peakRssBytes':100000000}}},
                'databaseVerification':{'acknowledgedEvents':790,'acknowledgedExactMatches':790}}
    def test_success_boundary_and_rejections(self):
        m=self.manifest();self.assertTrue(c.evaluate(m,plan['slo'])['pass'])
        m['summary']['outcomes']['POST:201']=78;m['summary']['outcomes']['POST:429']=2
        self.assertFalse(c.evaluate(m,plan['slo'])['pass'])
    def test_invalid_measurement_is_not_a_capacity_failure(self):
        m=self.manifest();m.update(status='invalid',validity={'reasons':['Generator dropped iterations']})
        self.assertEqual(c.evaluate(m,plan['slo'])['classification'],'measurement-invalid')
    def test_unexpected_status_latency_memory_and_persistence_fail(self):
        base=self.manifest()
        variants=[]
        for status in ['POST:500','POST:400']:
            m=copy.deepcopy(base);m['summary']['outcomes'][status]=1;variants.append(m)
        m=copy.deepcopy(base);m['summary']['latencyByMethodStatus']['POST:201']['p95Ms']=500;variants.append(m)
        m=copy.deepcopy(base);m['summary']['samples']['measure:service']['peakRssBytes']=536870913;variants.append(m)
        m=copy.deepcopy(base);m['databaseVerification']['acknowledgedExactMatches']=789;variants.append(m)
        for m in variants:
            with self.subTest(manifest=m):self.assertFalse(c.evaluate(m,plan['slo'])['pass'])

if __name__=='__main__':unittest.main(verbosity=2)
