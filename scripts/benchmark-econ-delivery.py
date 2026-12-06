#!/usr/bin/env python3
"""Synthetic driver benchmark; imports drivers but replaces all HTTP and clock IO.

No network, Telegram calls, real recipients, credentials, or persistent ledgers.
Server models atomic six-recipient claims across six shards, membership latency,
Telegram send latency, and ONE global 20-message/second reservation clock.
Wall time is scaled; production projections are expressly not predictions.
"""
import argparse
import contextlib
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import threading
import statistics
import time
from urllib.parse import parse_qs, urlsplit

DATE = '2026-12-06'


class Clock:
    def __init__(self, scale):
        self.scale = scale
        self.origin = time.monotonic()

    def monotonic(self):
        return (time.monotonic() - self.origin) / self.scale

    def sleep(self, duration):
        time.sleep(max(0, duration) * self.scale)


class SyntheticServer:
    def __init__(self, clock, count, scenario):
        self.clock, self.count, self.scenario = clock, count, scenario
        self.lock = threading.Lock()
        self.pending = [[i for i in range(count) if i % 6 == shard] for shard in range(6)]
        self.claimed, self.sent, self.skipped = set(), set(), set()
        self.duplicate_claims = self.duplicate_sends = 0
        self.active = self.maximum_active = self.calls = self.reads = 0
        self.next_slot = self.pause_until = 0.0
        self.starts = []
        self.cooldown_violations = 0
        self.latencies = {
            'light': (0.03, 0.05, 0.03, 0),
            'membership_latency': (0.15, 1.2, 0.3, 0),
            'stragglers': (0.15, 0.7, 0.2, 18),
            'shared_cooldown': (0.1, 0.4, 0.1, 9),
        }[scenario]

    def request(self, base, key, path, method='GET', timeout=240):
        assert base == 'https://synthetic.invalid' and key == 'SYNTHETIC'
        query = parse_qs(urlsplit(path).query)
        assert query.get('date', query.get('ref')) == [DATE]
        api, member, send, straggler = self.latencies
        if path.startswith('/admin/batch?'):
            assert method == 'GET'
            self.clock.sleep(api)
            with self.lock:
                self.reads += 1
                remaining = self.count - len(self.sent) - len(self.skipped)
            return 200, {'ok': True, 'batch': {'kind': 'digest', 'ref': DATE, 'remaining': remaining}}
        assert method == 'POST' and path.startswith('/admin/econ-digest?')
        assert query['shards'] == ['6']
        shard = int(query['shard'][0])
        with self.lock:
            self.calls += 1
            call = self.calls
            if self.scenario == 'shared_cooldown' and call == 19:
                self.pause_until = self.clock.monotonic() + 4
            if self.clock.monotonic() < self.pause_until:
                return 200, {'ok': True, 'business_date': DATE, 'throttled': True,
                             'retry_after': self.pause_until - self.clock.monotonic()}
            chosen, self.pending[shard] = self.pending[shard][:6], self.pending[shard][6:]
            self.duplicate_claims += len(set(chosen) & self.claimed)
            self.claimed.update(chosen)
            self.active += 1
            self.maximum_active = max(self.maximum_active, self.active)
        try:
            self.clock.sleep(api + (straggler if call % 18 == 0 else 0))
            for account in chosen:
                self.clock.sleep(member)
                if account % 13 == 0:
                    with self.lock:
                        self.skipped.add(account)
                    continue
                with self.lock:
                    now = self.clock.monotonic()
                    slot = max(now, self.next_slot, self.pause_until)
                    self.next_slot = slot + 0.05
                self.clock.sleep(slot - self.clock.monotonic())
                # Re-reserve old slots behind a newly published global pause;
                # a cooldown must not release all already queued sends at once.
                while True:
                    with self.lock:
                        if slot < self.pause_until:
                            slot = max(self.pause_until, self.next_slot)
                            self.next_slot = slot + 0.05
                        delay = slot - self.clock.monotonic()
                    if delay <= 0:
                        break
                    self.clock.sleep(delay)
                with self.lock:
                    self.starts.append(self.clock.monotonic())
                    if self.clock.monotonic() < self.pause_until:
                        self.cooldown_violations += 1
                self.clock.sleep(send)
                with self.lock:
                    self.duplicate_sends += account in self.sent
                    self.sent.add(account)
            body = {'ok': True, 'business_date': DATE, 'processed': len(chosen)}
            if not chosen:
                body['done'] = True
            return 200, body
        finally:
            with self.lock:
                self.active -= 1


def load(path, name):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def benchmark(path, label, scenario, count, scale):
    driver = load(path, 'synthetic_' + label + '_' + scenario)
    clock = Clock(scale)
    server = SyntheticServer(clock, count, scenario)
    driver.time = clock
    driver.window_seconds = lambda date: 7200 if date == DATE else 0
    driver.request = server.request
    begin = time.monotonic()
    with contextlib.redirect_stdout(io.StringIO()):
        result = driver.run_phase('https://synthetic.invalid', 'SYNTHETIC', DATE, 'digest',
                                  clock.monotonic() + 1200)
    elapsed = time.monotonic() - begin
    expected_sent = {i for i in range(count) if i % 13}
    assert result == 0, (label, scenario, 'unverified completion')
    assert server.sent == expected_sent, (label, scenario, 'missing/invalid recipient')
    assert server.claimed == set(range(count)), (label, scenario, 'claim coverage')
    assert not server.duplicate_claims and not server.duplicate_sends
    assert not server.active and not server.cooldown_violations
    assert server.sent.isdisjoint(server.skipped)
    assert all(not pending for pending in server.pending)
    return {'driver': label, 'scenario': scenario, 'wall_seconds': round(elapsed, 4),
            'scaled_model_seconds': round(elapsed / scale, 2), 'snapshot': count,
            'sent': len(server.sent), 'membership_skipped': len(server.skipped),
            'send_requests': server.calls, 'progress_reads': server.reads,
            'peak_inflight_requests': server.maximum_active,
            'duplicate_claims': server.duplicate_claims, 'duplicate_sends': server.duplicate_sends,
            'invalid_sends': len(server.sent - expected_sent), 'remaining': 0,
            'cooldown_violations': server.cooldown_violations, 'exit': result}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--old', default='/workspace/sobhan-student-import/scripts/econ-digest.py')
    parser.add_argument('--new', default=str(Path(__file__).with_name('econ-digest.py')))
    parser.add_argument('--output', default='/tmp/econ-throughput-benchmark.json')
    parser.add_argument('--scale', type=float, default=0.02)
    parser.add_argument('--count', type=int, default=600)
    parser.add_argument('--repeats', type=int, default=2)
    args = parser.parse_args()
    if args.scale <= 0 or args.count <= 0 or args.repeats <= 0:
        parser.error('scale and count must be positive')
    rows = []
    for scenario in ('light', 'membership_latency', 'stragglers', 'shared_cooldown'):
        trials = []
        for trial in range(args.repeats):
            # Alternate execution order to limit warm-up/order bias.
            order = [('old', args.old, 'barrier'), ('new', args.new, 'independent')]
            if trial % 2:
                order.reverse()
            pair = {key: benchmark(path, label, scenario, args.count, args.scale)
                    for key, path, label in order}
            pair['speedup'] = pair['old']['wall_seconds'] / pair['new']['wall_seconds']
            trials.append(pair)
        old_seconds = statistics.median(t['old']['scaled_model_seconds'] for t in trials)
        new_seconds = statistics.median(t['new']['scaled_model_seconds'] for t in trials)
        ratio = old_seconds / new_seconds
        rows.append({'scenario': scenario, 'trials': trials,
                     'old_median_model_seconds': round(old_seconds, 2),
                     'new_median_model_seconds': round(new_seconds, 2),
                     'speedup': round(ratio, 3),
                     'observed_speedup_range': [round(min(t['speedup'] for t in trials), 3),
                                                round(max(t['speedup'] for t in trials), 3)],
                     'duration_reduction_percent': round(100 * (1 - 1 / ratio), 1)})
        print(f'{scenario}: old={old_seconds:.2f} new={new_seconds:.2f} model seconds; {ratio:.2f}x', flush=True)
    evidence = {'synthetic_only': True, 'scale': args.scale, 'repeats': args.repeats, 'global_messages_per_second': 20,
                'accounts_per_request': 6, 'workers': 18, 'shards': 6,
                'drivers_sha256': {label: hashlib.sha256(Path(path).read_bytes()).hexdigest()
                                   for label, path in [('old', args.old), ('new', args.new)]},
                'limitations': ['Synthetic server is not production D1, Cloudflare or Telegram.',
                               'Real thread scheduling is unscaled; timer overhead affects scaled measurements.',
                               'Claims and cooldown enforcement are simulated, not a test of server SQL.',
                               'No production delivery-time guarantee or projection follows from these numbers.'],
                'results': rows}
    Path(args.output).write_text(json.dumps(evidence, indent=2) + '\n')
    print('Evidence:', args.output)


if __name__ == '__main__':
    main()
