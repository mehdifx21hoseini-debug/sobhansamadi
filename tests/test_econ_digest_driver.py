import importlib.util
import pathlib
import subprocess
import unittest
from datetime import datetime
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

ROOT = pathlib.Path(__file__).parents[1]
spec = importlib.util.spec_from_file_location('econ_digest', ROOT / 'scripts/econ-digest.py')
d = importlib.util.module_from_spec(spec)
spec.loader.exec_module(d)


def ledger(remaining=0, ref='2026-12-02', kind='digest'):
    return 200, {'ok': True, 'batch': {'kind': kind, 'ref': ref, 'remaining': remaining}}


class DigestTests(unittest.TestCase):
    def test_tehran_date_at_utc_midnight_boundary(self):
        utc = datetime.fromisoformat('2026-12-01T22:00:00+00:00')
        self.assertEqual(d.select_date('', utc), '2026-12-02')
        with self.assertRaises(ValueError):
            d.select_date('2026-12-2')

    def test_window_boundaries_and_stale_dates(self):
        for clock, allowed in [('07:29:59', False), ('07:30:00', True),
                               ('09:59:59', True), ('10:00:00', False)]:
            now = datetime.fromisoformat('2026-12-02T' + clock + '+03:30')
            self.assertEqual(d.window_seconds('2026-12-02', now) > 0, allowed)
            self.assertEqual(d.window_seconds('2026-12-01', now), 0)

    def test_completion_requires_exact_aggregate(self):
        self.assertTrue(d.complete(*ledger(), '2026-12-02'))
        for response in [ledger(None), ledger(True), ledger(1), ledger(0, '2026-12-01'),
                         (200, {'ok': True, 'done': True}), (503, ledger()[1])]:
            self.assertFalse(d.complete(*response, '2026-12-02'))

    def simulate(self, handler, duration=20, kind="digest", both=False):
        clock = [0.0]
        sleeps = []
        def sleep(seconds):
            sleeps.append(seconds)
            clock[0] += seconds
        with patch.object(d, 'window_seconds', return_value=3600), \
             patch.object(d, 'RUN_SECONDS', duration), \
             patch.object(d.time, 'monotonic', side_effect=lambda: clock[0]), \
             patch.object(d.time, 'sleep', side_effect=sleep), \
             patch.object(d, 'request', side_effect=handler), patch('builtins.print'):
            if both:
                result = d.run('https://worker.invalid', 'test-key', '2026-12-02')
            else:
                result = d.run_phase('https://worker.invalid', 'test-key', '2026-12-02', kind, duration)
        return result, sleeps

    def test_eighteen_workers_three_per_shard_post_no_force(self):
        sends = []
        reads = [0]
        def handler(base, key, path, method='GET', timeout=240):
            if '/batch?' in path:
                reads[0] += 1
                return ledger(1 if reads[0] == 1 else 0)
            sends.append((path, method))
            return 200, {'ok': True, 'done': True}
        result, _ = self.simulate(handler)
        self.assertEqual(result, 0)
        self.assertEqual(len(sends), 18)
        shards = []
        for path, method in sends:
            self.assertEqual(method, 'POST')
            args = parse_qs(urlsplit(path).query)
            self.assertEqual(args['date'], ['2026-12-02'])
            self.assertEqual(args['shards'], ['6'])
            self.assertNotIn('force', args)
            shards.append(int(args['shard'][0]))
        self.assertEqual(sorted(shards), sorted(list(range(6)) * 3))

    def test_busy_and_retry_after_are_not_completion(self):
        sends = []
        def handler(base, key, path, method='GET', timeout=240):
            if '/batch?' in path:
                return ledger(5)
            sends.append(path)
            return 429, {'ok': False, 'busy': True, 'retry_after': 100}
        result, sleeps = self.simulate(handler, duration=55)
        self.assertEqual(result, 1)
        self.assertEqual(len(sends), 18)  # No retry before Telegram's wait.
        self.assertEqual(sum(sleeps), 55)

    def test_individual_exceptions_wait_for_all_responses(self):
        finished = []
        def handler(base, key, path, method='GET', timeout=240):
            if '/batch?' in path:
                return ledger(2)
            finished.append(path)
            if len(finished) % 2:
                raise RuntimeError('private exception must not be logged')
            return 200, {'ok': True, 'throttled': True}
        result, _ = self.simulate(handler, duration=5)
        self.assertEqual(result, 1)
        self.assertEqual(len(finished), 18)

    def test_rejected_date_fails_after_joining_requests(self):
        finished = []
        def handler(base, key, path, method='GET', timeout=240):
            if '/batch?' in path:
                return ledger(2)
            finished.append(path)
            return 409, {'ok': False, 'business_date': '2026-12-01'}
        result, _ = self.simulate(handler)
        self.assertEqual(result, 1)
        self.assertEqual(len(finished), 18)

    def test_outside_window_never_calls_server(self):
        with patch.object(d, 'window_seconds', return_value=0), patch.object(d, 'request') as req, patch('builtins.print'):
            self.assertEqual(d.run('https://worker.invalid', 'key', '2026-12-02'), 1)
            req.assert_not_called()

    def test_final_read_can_verify_completion_after_timeout(self):
        reads = [0]
        def handler(base, key, path, method='GET', timeout=240):
            if '/batch?' in path:
                reads[0] += 1
                return ledger(0 if reads[0] > 1 else 1)
            return 200, {'ok': True, 'retry_after': 100}
        result, _ = self.simulate(handler, duration=5)
        self.assertEqual(result, 0)

    def test_no_holiday_after_confirmed_digest_is_successful_noop(self):
        calls = []
        def handler(base, key, path, method='GET', timeout=240):
            calls.append((path, method))
            if '/batch?' in path:
                kind = parse_qs(urlsplit(path).query)['kind'][0]
                return ledger(0 if kind == 'digest' else None, kind=kind)
            self.assertIn('/admin/econ-holiday?', path)
            return 200, {'ok': True, 'done': True, 'business_date': '2026-12-02',
                         'skipped': 'امروز تعطیل نیست'}
        result, _ = self.simulate(handler, both=True)
        self.assertEqual(result, 0)
        self.assertEqual(sum(method == 'POST' for _, method in calls), 18)
        self.assertEqual(parse_qs(urlsplit(calls[0][0]).query)['kind'], ['digest'])

    def test_real_holiday_needs_matching_aggregate_not_worker_done(self):
        rounds = [0]
        posts = []
        def handler(base, key, path, method='GET', timeout=240):
            if '/batch?' in path:
                kind = parse_qs(urlsplit(path).query)['kind'][0]
                if kind == 'digest':
                    return ledger()
                rounds[0] += 1
                return ledger(0 if rounds[0] >= 3 else 6, kind='holiday')
            posts.append(path)
            args = parse_qs(urlsplit(path).query)
            self.assertEqual(args['date'], ['2026-12-02'])
            self.assertEqual(args['shards'], ['6'])
            self.assertNotIn('force', args)
            return 200, {'ok': True, 'done': True}
        result, _ = self.simulate(handler, both=True)
        self.assertEqual(result, 0)
        self.assertEqual(len(posts), 36)  # First done round did not finish stage.

    def test_holiday_pending_fails_without_relabelling_digest(self):
        def handler(base, key, path, method='GET', timeout=240):
            if '/batch?' in path:
                kind = parse_qs(urlsplit(path).query)['kind'][0]
                return ledger(0 if kind == 'digest' else 6, kind=kind)
            return 200, {'ok': True, 'retry_after': 100}
        result, _ = self.simulate(handler, duration=5, both=True)
        self.assertEqual(result, 1)

    def test_generic_holiday_done_or_wrong_ledger_never_proves_completion(self):
        def handler(base, key, path, method='GET', timeout=240):
            if '/batch?' in path:
                return ledger(0)  # Wrong kind for holiday, even with zero.
            return 200, {'ok': True, 'done': True}
        result, _ = self.simulate(handler, duration=5, kind='holiday')
        self.assertEqual(result, 1)

    def test_no_holiday_wrong_business_date_is_rejected(self):
        def handler(base, key, path, method='GET', timeout=240):
            if '/batch?' in path:
                return ledger(None, kind='holiday')
            return 200, {'ok': True, 'done': True, 'skipped': 'امروز تعطیل نیست',
                         'business_date': '2026-12-01'}
        result, _ = self.simulate(handler, kind='holiday')
        self.assertEqual(result, 1)

    def test_no_holiday_waits_for_every_inflight_response(self):
        finished = []
        def handler(base, key, path, method='GET', timeout=240):
            if '/batch?' in path:
                return ledger(None, kind='holiday')
            finished.append(path)
            if len(finished) % 2:
                raise RuntimeError('transient transport error')
            return 200, {'ok': True, 'done': True, 'skipped': 'امروز تعطیل نیست'}
        result, _ = self.simulate(handler, kind='holiday')
        self.assertEqual(result, 0)
        self.assertEqual(len(finished), 18)

    def test_timeout_cap_240_and_shared_deadline(self):
        timeouts = []
        def handler(base, key, path, method='GET', timeout=240):
            timeouts.append(timeout)
            if '/batch?' in path:
                return ledger(6)
            return 200, {'ok': True, 'retry_after': 1000}
        result, _ = self.simulate(handler, duration=400)
        self.assertEqual(result, 1)
        self.assertIn(240, timeouts)
        self.assertTrue(all(0 < timeout <= 240 for timeout in timeouts))
        with patch.object(d, 'window_seconds', return_value=3600), \
             patch.object(d.time, 'monotonic', return_value=10), \
             patch.object(d, 'run_phase', side_effect=[0, 1]) as phase, patch('builtins.print') as output:
            self.assertEqual(d.run('https://worker.invalid', 'key', '2026-12-02'), 1)
        self.assertEqual([call.args[3] for call in phase.call_args_list], ['digest', 'holiday'])
        self.assertEqual(phase.call_args_list[0].args[4], phase.call_args_list[1].args[4])
        self.assertTrue(any('Digest remains complete' in str(call) for call in output.call_args_list))

    def test_curl_secret_on_stdin_and_no_redirects_or_transport_retry(self):
        response = subprocess.CompletedProcess([], 0, ' {"ok":true}\n200', '')
        with patch.object(d.subprocess, 'run', return_value=response) as call:
            self.assertEqual(d.request('https://worker.invalid', 'private-key', '/admin/batch')[0], 200)
        args, kwargs = call.call_args
        self.assertNotIn('private-key', ' '.join(args[0]))
        self.assertIn('private-key', kwargs['input'])
        self.assertNotIn('--location', args[0])
        self.assertNotIn('--retry', args[0])

    def test_workflow_has_no_schedule_or_force_and_quotes_input(self):
        text = (ROOT / '.github/workflows/econ-digest.yml').read_text()
        self.assertNotIn('\n  schedule:', text)
        self.assertNotIn('force=1', text)
        self.assertIn('contents: read', text)
        self.assertIn('--date "$BUSINESS_DATE"', text)


if __name__ == '__main__':
    unittest.main()
