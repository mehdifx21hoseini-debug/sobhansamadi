import importlib.util,pathlib,threading,unittest
from unittest.mock import patch
spec=importlib.util.spec_from_file_location('fast',pathlib.Path(__file__).parents[1]/'scripts/telegram-broadcast-fast.py');fast=importlib.util.module_from_spec(spec);spec.loader.exec_module(fast)
class FastDriverTests(unittest.TestCase):
    def test_shard_completion_stops_only_that_worker(self):
        stop=threading.Event()
        with patch.object(fast,'request',return_value={'ok':True,'shard_done':True,'remaining':12}):result=fast.drain(3,float('inf'),stop)
        self.assertTrue(result['shard_done']);self.assertFalse(stop.is_set())
    def test_pause_stops_further_requests_across_workers(self):
        stop=threading.Event()
        with patch.object(fast,'request',return_value={'ok':True,'paused':True}) as req:result=fast.drain(0,float('inf'),stop)
        self.assertTrue(stop.is_set());self.assertTrue(result['paused']);self.assertEqual(req.call_count,1)
    def test_all_eight_shards_run_without_requeueing_when_done(self):
        seen=[]
        with patch.dict(fast.os.environ,{'WORKER_ADMIN_KEY':'test'}),patch.object(fast,'request',side_effect=lambda shard:(seen.append(shard) or {'ok':True,'done':True})),patch.object(fast.subprocess,'run') as run,patch('builtins.print'):fast.main()
        self.assertEqual(sorted(seen),list(range(8)));run.assert_not_called()
    def test_deadline_hands_persisted_work_to_one_continuation(self):
        with patch.dict(fast.os.environ,{'WORKER_ADMIN_KEY':'test'}),patch.object(fast,'drain',return_value={'budget_ended':True}),patch.object(fast.subprocess,'run') as run,patch('builtins.print'):fast.main()
        self.assertEqual(run.call_count,1);self.assertIn('telegram-broadcast-fast.yml',run.call_args.args[0])
if __name__=='__main__':unittest.main()
