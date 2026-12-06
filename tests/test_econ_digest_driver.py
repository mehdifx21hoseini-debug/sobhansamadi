import importlib.util
import pathlib
import subprocess
import unittest
import threading
import time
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
        # Real short monotonic deadlines avoid races between fake clocks in
        # concurrently executing request handlers.
        duration = min(duration / 1000, 0.4)
        with patch.object(d, 'window_seconds', return_value=3600), \
             patch.object(d, 'RUN_SECONDS', duration), \
             patch.object(d, 'HTTP_MARGIN', 0.001), \
             patch.object(d, 'PROGRESS_INTERVAL', 0.005), \
             patch.object(d, 'LOCAL_BACKOFF', 0.02), \
             patch.object(d, 'request', side_effect=handler), patch('builtins.print'):
            if both:
                result = d.run('https://worker.invalid', 'test-key', '2026-12-02')
            else:
                result = d.run_phase('https://worker.invalid', 'test-key', '2026-12-02', kind,
                                     time.monotonic() + duration)
        return result, []

    def test_eighteen_workers_three_per_shard_post_no_force(self):
        sends = []
        reads = [0]
        def handler(base, key, path, method='GET', timeout=240):
            if '/batch?' in path:
                reads[0] += 1
                return ledger(0 if len(sends) >= 18 else 1)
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
        self.assertGreater(len(sends), 0)
        self.assertLessEqual(len(sends), 18)  # Shared Telegram pause prevents refill.
        self.assertEqual(sleeps, [])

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
        self.assertGreater(len(finished), 0)

    def test_rejected_date_fails_after_joining_requests(self):
        finished = []
        def handler(base, key, path, method='GET', timeout=240):
            if '/batch?' in path:
                return ledger(2)
            finished.append(path)
            return 409, {'ok': False, 'business_date': '2026-12-01'}
        result, _ = self.simulate(handler)
        self.assertEqual(result, 1)
        self.assertGreater(len(finished), 0)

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
        result, _ = self.simulate(handler, duration=400, both=True)
        self.assertEqual(result, 0)
        self.assertGreaterEqual(len(posts), 18)  # Worker done alone never completes the phase.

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
            return 200, {'ok': True, 'done': True, 'skipped': 'امروز تعطیل نیست', 'business_date': '2026-12-02'}
        result, _ = self.simulate(handler, kind='holiday')
        self.assertEqual(result, 0)
        self.assertGreater(len(finished), 0)

    def test_timeout_cap_240_and_shared_deadline(self):
        timeouts = []
        def handler(base, key, path, method='GET', timeout=240):
            timeouts.append(timeout)
            if '/batch?' in path:
                return ledger(6)
            return 200, {'ok': True, 'retry_after': 1000}
        result, _ = self.simulate(handler, duration=400)
        self.assertEqual(result, 1)
        self.assertTrue(any(timeout < 0.5 for timeout in timeouts))
        self.assertTrue(all(0 < timeout <= 240 for timeout in timeouts))
        with patch.object(d, 'window_seconds', return_value=3600), \
             patch.object(d.time, 'monotonic', return_value=10), \
             patch.object(d, 'run_phase', side_effect=[0, 1]) as phase, patch('builtins.print') as output:
            self.assertEqual(d.run('https://worker.invalid', 'key', '2026-12-02'), 1)
        self.assertEqual([call.args[3] for call in phase.call_args_list], ['digest', 'holiday'])
        self.assertEqual(phase.call_args_list[0].args[4], phase.call_args_list[1].args[4])
        self.assertTrue(any('Digest remains complete' in str(call) for call in output.call_args_list))

    def test_slow_worker_does_not_block_independent_refill_or_success_join(self):
        slow_started = threading.Event()
        release = threading.Event()
        refilled = threading.Event()
        count = [0]
        lock = threading.Lock()
        def handler(base, key, path, method='GET', timeout=240):
            if '/batch?' in path:
                return ledger(0 if refilled.is_set() else 1)
            with lock:
                count[0] += 1
                number = count[0]
            if number == 1:
                slow_started.set()
                self.assertTrue(release.wait(2))
            elif number > 18:
                refilled.set()
            return 200, {'ok': True}
        result = []
        with patch.object(d, 'window_seconds', return_value=3600), \
             patch.object(d, 'HTTP_MARGIN', 0.001), \
             patch.object(d, 'PROGRESS_INTERVAL', 0.01), \
             patch.object(d, 'request', side_effect=handler), patch('builtins.print'):
            runner = threading.Thread(target=lambda: result.append(d.run_phase(
                'https://worker.invalid', 'key', '2026-12-02', 'digest', time.monotonic() + 1)))
            runner.start()
            try:
                self.assertTrue(slow_started.wait(1))
                self.assertTrue(refilled.wait(1))
                time.sleep(0.03)
                self.assertTrue(runner.is_alive())  # Zero ledger cannot skip join.
            finally:
                release.set()
                runner.join(2)
        self.assertEqual(result, [0])

    def test_busy_slot_backoff_does_not_delay_other_slots(self):
        calls = [0]
        lock = threading.Lock()
        def handler(base, key, path, method='GET', timeout=240):
            if '/batch?' in path:
                return ledger(0 if calls[0] > 18 else 1)
            with lock:
                calls[0] += 1
                number = calls[0]
            return 200, {'ok': True, 'busy': number == 1}
        with patch.object(d, 'LOCAL_BACKOFF', 10):
            # Other slots refill while the busy slot remains in backoff.
            with patch.object(d, 'window_seconds', return_value=3600), \
                 patch.object(d, 'HTTP_MARGIN', .001), \
                 patch.object(d, 'PROGRESS_INTERVAL', .005), \
                 patch.object(d, 'request', side_effect=handler), patch('builtins.print'):
                result = d.run_phase('https://worker.invalid', 'key',
                    '2026-12-02', 'digest', time.monotonic() + .2)
        self.assertEqual(result, 0)
        self.assertGreater(calls[0], 18)

    def test_shared_retry_pause_uses_max_and_local_busy_does_not_pause_others(self):
        timestamps = []
        lock = threading.Lock()
        start = time.monotonic()
        def handler(base, key, path, method='GET', timeout=240):
            if '/batch?' in path:
                return ledger(1)
            with lock:
                timestamps.append(time.monotonic())
                number = len(timestamps)
            if number == 1:
                return 429, {'ok': False, 'retry_after': 1}
            if number == 2:
                time.sleep(0.01)
                return 429, {'ok': False, 'retry_after': 2}
            return 200, {'ok': True, 'busy': True}
        with patch.object(d, 'retry_delay', side_effect=lambda body: {1: .08, 2: .16}.get(body.get('retry_after'), 0)):
            result, _ = self.simulate(handler, duration=280)
        self.assertEqual(result, 1)
        # The second, longer pause extends rather than replaces/shortens the
        # shared deadline. Initial requests may already be in flight.
        self.assertTrue(all(t - start < .04 or t - start >= .16 for t in timestamps))
        self.assertTrue(any(t - start >= .16 for t in timestamps))

    def test_no_holiday_requires_explicit_date(self):
        def handler(base, key, path, method='GET', timeout=240):
            if '/batch?' in path:
                return ledger(None, kind='holiday')
            return 200, {'ok': True, 'done': True, 'skipped': 'امروز تعطیل نیست'}
        result, _ = self.simulate(handler, kind='holiday')
        self.assertEqual(result, 1)

    def test_late_fatal_overrides_observed_zero_after_all_inflight_join(self):
        started = threading.Event()
        zero_read = threading.Event()
        finished = threading.Event()
        reads = [0]
        def handler(base, key, path, method='GET', timeout=240):
            if '/batch?' in path:
                reads[0] += 1
                if reads[0] > 1:
                    zero_read.set()
                    return ledger()
                return ledger(1)
            if not started.is_set():
                started.set()
                self.assertTrue(zero_read.wait(1))
                finished.set()
                return 409, {'ok': False, 'business_date': '2026-12-01'}
            return 200, {'ok': True, 'done': True}
        result, _ = self.simulate(handler, duration=400)
        self.assertTrue(finished.is_set())
        self.assertEqual(result, 1)

    def test_http_timeout_is_capped_at_240_with_long_remaining_budget(self):
        timeouts = []
        def handler(base, key, path, method='GET', timeout=240):
            timeouts.append(timeout)
            if '/batch?' in path:
                return ledger(1)
            return 403, {'ok': False}
        with patch.object(d, 'window_seconds', return_value=3600), \
             patch.object(d, 'request', side_effect=handler), patch('builtins.print'):
            self.assertEqual(d.run_phase('https://worker.invalid', 'key',
                '2026-12-02', 'digest', time.monotonic() + 300), 1)
        self.assertTrue(timeouts)
        self.assertEqual(set(timeouts), {240})

    def test_terminal_failed_ledger_never_completes_and_initial_read_fails_immediately(self):
        code, body = ledger()
        for failed in (1, 2.5):
            body['batch']['failed'] = failed
            self.assertFalse(d.complete(code, body, '2026-12-02'))
        body['batch']['failed'] = 1
        with patch.object(d, 'window_seconds', return_value=3600), \
             patch.object(d, 'request', return_value=(code, body)) as req, patch('builtins.print'):
            self.assertEqual(d.run_phase('https://worker.invalid', 'key',
                '2026-12-02', 'digest', time.monotonic() + 3300), 1)
            self.assertEqual(req.call_count, 1)
        body['batch']['failed'] = 0
        self.assertTrue(d.complete(code, body, '2026-12-02'))
        del body['batch']['failed']
        self.assertTrue(d.complete(code, body, '2026-12-02'))

    def test_periodic_terminal_failure_stops_and_joins_slow_worker(self):
        started = threading.Event()
        finished = threading.Event()
        reads = [0]
        def handler(base, key, path, method='GET', timeout=240):
            if '/batch?' in path:
                reads[0] += 1
                code, body = ledger(1 if reads[0] == 1 else 0)
                body['batch']['failed'] = 1
                return code, body
            if not started.is_set():
                started.set()
                time.sleep(.04)
                finished.set()
            return 200, {'ok': True, 'busy': True}
        result, _ = self.simulate(handler, duration=400)
        self.assertEqual(result, 1)
        self.assertTrue(finished.is_set())
        self.assertEqual(reads[0], 2)

    def test_aggregate_logs_reject_wrong_date_bool_and_untrusted_counts(self):
        code, body = ledger(3)
        body['batch'].update(sent=4, failed=0)
        with patch('builtins.print') as output:
            d.log_progress(code, body, '2026-12-02', 'digest', 18, 0, time.monotonic())
        message = output.call_args.args[0]
        self.assertIn('remaining=3 sent=4 failed=0', message)
        body['batch'].update(remaining=True, sent='PRIVATE', failed=False)
        with patch('builtins.print') as output:
            d.log_progress(code, body, '2026-12-02', 'digest', 18, 0, time.monotonic())
        message = output.call_args.args[0]
        for forbidden in ('remaining=', 'sent=', 'failed=', 'PRIVATE', 'True', 'False'):
            self.assertNotIn(forbidden, message)
        with patch('builtins.print') as output:
            d.log_progress(code, body, '2026-12-03', 'digest', 18, 0, time.monotonic())
            output.assert_not_called()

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
