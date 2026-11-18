import importlib.util
import unittest
from pathlib import Path
spec=importlib.util.spec_from_file_location('recovery',Path(__file__).with_name('recovery.py'))
r=importlib.util.module_from_spec(spec);spec.loader.exec_module(r)

class RecoveryTests(unittest.TestCase):
    profile=dict(measureSeconds=20,recoveryTailSeconds=15,recoveryBinSeconds=5,recoverySustainSeconds=10,rate=2,recoveryPostP95Ms=500,recoveryGetP95Ms=250)
    def records(self):
        return [dict(phase='measure',scenarioOffsetMs=i*500,method='POST' if i%2 else 'GET',status=201 if i%2 else 200,durationMs=5) for i in range(40)]
    def test_does_not_invent_overload(self):
        result=r.assess(self.records(),self.profile)
        self.assertEqual(result['status'],'overload-not-observed');self.assertIsNone(result['sustainedRecoverySeconds'])
    def test_recovery_requires_sustained_nonempty_success(self):
        records=self.records();records[0]['status']=429;records[12]['status']=429
        result=r.assess(records,self.profile)
        self.assertEqual(result['status'],'recovered');self.assertEqual(result['sustainedRecoverySeconds'],5)
        self.assertEqual(r.assess(records[:20],self.profile)['status'],'not-recovered')
    def test_tail_latency_failure_prevents_recovery(self):
        records=self.records();records[0]['status']=429
        for row in records[20:]:row['durationMs']=1000
        self.assertEqual(r.assess(records,self.profile)['status'],'not-recovered')

if __name__=='__main__':unittest.main(verbosity=2)
