"""The driver must avoid extra latency without ignoring Telegram flood waits."""
import importlib.util
import pathlib
import unittest
from unittest.mock import patch

spec=importlib.util.spec_from_file_location('broadcast_driver',pathlib.Path(__file__).parents[1]/'scripts/telegram-broadcast.py')
driver=importlib.util.module_from_spec(spec)
spec.loader.exec_module(driver)

class DriverPacingTests(unittest.TestCase):
    def run_responses(self, responses):
        sleeps=[]
        with patch.dict(driver.os.environ,{'WORKER_ADMIN_KEY':'test-only'}), patch.object(driver,'request',side_effect=responses), patch.object(driver.time,'monotonic',return_value=0), patch.object(driver.time,'sleep',side_effect=sleeps.append), patch('builtins.print'):
            driver.main()
        return sleeps
    def test_productive_batches_have_no_added_pause(self):
        self.assertEqual(self.run_responses([{'ok':True,'processed':6},{'ok':True,'idle':True}]),[])
    def test_telegram_wait_is_respected_with_one_second_margin(self):
        self.assertEqual(self.run_responses([{'ok':True,'retry_after':7},{'ok':True,'idle':True}]),[8])
    def test_transient_transport_failure_backs_off(self):
        self.assertEqual(self.run_responses([RuntimeError('offline'),{'ok':True,'processed':6},{'ok':True,'done':True}]),[5])

if __name__=='__main__': unittest.main()
