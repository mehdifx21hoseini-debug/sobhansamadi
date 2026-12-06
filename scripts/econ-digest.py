#!/usr/bin/env python3
"""Bounded digest drain. Cloudflare owns scheduling, dates and atomic claims.

Only aggregate, numeric progress is logged. A successful drain response is not
proof of completion: only the matching date's durable ledger can prove that.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor, wait, FIRST_COMPLETED
from datetime import datetime, time as wall_time
import json
import math
import os
import subprocess
import time
from urllib.parse import urlencode, urlsplit
from zoneinfo import ZoneInfo

TEHRAN = ZoneInfo("Asia/Tehran")
WORKERS = 18
SHARDS = 6
RUN_SECONDS = 55 * 60
PROGRESS_INTERVAL = 5
LOCAL_BACKOFF = 2
HTTP_MARGIN = 2


def now_tehran():
    return datetime.now(TEHRAN)


def window_seconds(date, now=None):
    now = (now or now_tehran()).astimezone(TEHRAN)
    if now.date().isoformat() != date or not wall_time(7, 30) <= now.time() < wall_time(10):
        return 0
    return (datetime.combine(now.date(), wall_time(10), TEHRAN) - now).total_seconds()


def select_date(value, now=None):
    now = now or now_tehran()
    if not value:
        return now.astimezone(TEHRAN).date().isoformat()
    parsed = datetime.strptime(value, "%Y-%m-%d").date().isoformat()
    if parsed != value:
        raise ValueError("Invalid business date")
    return parsed


def request(base, key, path, method="GET", timeout=240):
    # Secret goes through stdin, never argv, a temporary file or public logs.
    if any(c in key for c in '\r\n'):
        raise ValueError("Invalid key")
    header = 'x-admin-key: ' + key
    escaped = header.replace('\\', '\\\\').replace('"', '\\"')
    result = subprocess.run(
        ["curl", "--silent", "--show-error", "--config", "-", "--request", method,
         "--max-time", str(timeout), "--connect-timeout", str(min(15, timeout)),
         "--max-filesize", "1048576", "--write-out", "\n%{http_code}", base + path],
        input='header = "' + escaped + '"\n', text=True, capture_output=True,
        timeout=timeout + 2, check=False,
    )
    if result.returncode:
        raise RuntimeError("Transport failure")
    try:
        raw, code = result.stdout.rsplit("\n", 1)
        body = json.loads(raw)
        if not isinstance(body, dict):
            raise ValueError()
        return int(code), body
    except (ValueError, TypeError):
        raise RuntimeError("Invalid server response") from None


def retry_delay(body):
    parameters = body.get("parameters")
    value = body.get("retry_after", parameters.get("retry_after", 0)
                     if isinstance(parameters, dict) else 0)
    try:
        value = float(value)
        return math.ceil(value) + 1 if math.isfinite(value) and value > 0 else 0
    except (ValueError, TypeError, OverflowError):
        return 0


def matching_finished(code, body, date, kind="digest"):
    batch = body.get("batch", {})
    return (code == 200 and body.get("ok") is True and
            batch.get("kind") == kind and batch.get("ref") == date and
            type(batch.get("remaining")) is int and batch["remaining"] == 0)


def terminal_failed(code, body, date, kind="digest"):
    failed = body.get("batch", {}).get("failed", 0)
    return (matching_finished(code, body, date, kind) and
            type(failed) in (int, float) and failed > 0)


def complete(code, body, date, kind="digest"):
    return (matching_finished(code, body, date, kind) and
            not terminal_failed(code, body, date, kind))


def log_progress(code, body, date, kind, responses, errors, started):
    batch = body.get("batch", {})
    if (code != 200 or body.get("ok") is not True or
            batch.get("kind") != kind or batch.get("ref") != date):
        return
    # Never render arbitrary response values, identifiers or message content.
    counts = []
    for key in ("remaining", "sent", "failed"):
        value = batch.get(key)
        if type(value) is int and value >= 0:
            counts.append(f"{key}={value}")
    print(f"{kind.capitalize()} progress " + " ".join(counts) +
          f" responses={responses} errors={errors} elapsed={int(time.monotonic() - started)}s")


def run_phase(base, key, date, kind, deadline):
    if kind not in ("digest", "holiday"):
        raise ValueError("Invalid phase")
    label = kind.capitalize()
    started = time.monotonic()
    print(f"{label} start date={select_date(date)} workers={WORKERS} shards={SHARDS}")
    if not window_seconds(date):
        print(f"::warning::{label} refused: outside today's Tehran 07:30–10:00 window.")
        return 1
    batch_path = "/admin/batch?" + urlencode({"kind": kind, "ref": date})
    # Slots retain their shard identity, but refill independently. Progress has
    # its own executor so a slow ledger read cannot block delivery workers.
    ready_at = [0.0] * WORKERS
    pause_until = 0.0
    responses = errors = 0
    fatal = no_holiday = stopping = False
    next_progress = 0.0
    progress_future = None
    active = {}

    def available():
        return min(deadline - time.monotonic(), window_seconds(date))

    def http_timeout():
        return min(240, available() - HTTP_MARGIN)

    def observe_pause(body):
        nonlocal pause_until
        delay = retry_delay(body)
        if delay:
            pause_until = max(pause_until, time.monotonic() + delay)

    # Avoid opening send requests for an already completed phase. No delivery
    # is in flight yet, so this initial verification cannot hold up workers.
    if http_timeout() > 0:
        try:
            code, progress = request(base, key, batch_path, timeout=http_timeout())
            observe_pause(progress)
            log_progress(code, progress, date, kind, responses, errors, started)
            if terminal_failed(code, progress, date, kind):
                print(f"::error::{label} terminal ledger contains failed deliveries.")
                return 1
            if complete(code, progress, date, kind):
                print(f"{label} complete: matching ledger remaining=0.")
                return 0
            if code in (400, 401, 403, 405, 409, 410, 422):
                print(f"::error::{label} progress access rejected.")
                return 1
        except Exception:
            pass
        next_progress = time.monotonic() + PROGRESS_INTERVAL

    with ThreadPoolExecutor(max_workers=WORKERS) as pool, \
            ThreadPoolExecutor(max_workers=1) as progress_pool:
        while True:
            now = time.monotonic()
            if available() <= HTTP_MARGIN:
                stopping = True
            if not stopping and progress_future is None and now >= next_progress:
                progress_future = progress_pool.submit(
                    request, base, key, batch_path, timeout=http_timeout())
            if not stopping and now >= pause_until:
                occupied = set(active.values())
                for index in range(WORKERS):
                    if index in occupied or now < ready_at[index]:
                        continue
                    timeout = http_timeout()
                    if timeout <= 0:
                        stopping = True
                        break
                    path = f"/admin/econ-{kind}?" + urlencode({
                        "date": date, "shards": SHARDS, "shard": index % SHARDS,
                    })
                    active[pool.submit(request, base, key, path, "POST", timeout)] = index
            pending = set(active)
            if progress_future is not None:
                pending.add(progress_future)
            if not pending and stopping:
                break
            if pending:
                finished, _ = wait(pending, timeout=0.1, return_when=FIRST_COMPLETED)
            else:
                time.sleep(min(0.1, max(0, available())))
                finished = set()
            for future in finished:
                if future is progress_future:
                    progress_future = None
                    next_progress = time.monotonic() + PROGRESS_INTERVAL
                    try:
                        code, progress = future.result()
                        observe_pause(progress)
                        log_progress(code, progress, date, kind, responses, errors, started)
                        if terminal_failed(code, progress, date, kind):
                            fatal = stopping = True
                        if complete(code, progress, date, kind):
                            stopping = True
                        if code in (400, 401, 403, 405, 409, 410, 422):
                            fatal = stopping = True
                    except Exception:
                        pass  # Never infer completion from a failed read.
                    continue
                index = active.pop(future)
                responses += 1
                delay = 0
                try:
                    code, body = future.result()
                    observe_pause(body)
                    response_date = body.get("business_date", body.get("date"))
                    if response_date is not None and response_date != date:
                        fatal = stopping = True
                    if code in (400, 401, 403, 405, 409, 410, 422):
                        fatal = stopping = True
                    elif code != 200 or body.get("ok") is not True:
                        errors += 1
                        delay = 5
                    if (kind == "holiday" and code == 200 and body.get("ok") is True
                            and body.get("done") is True
                            and body.get("skipped") == "امروز تعطیل نیست"
                            and response_date == date):
                        no_holiday = stopping = True
                    if any(body.get(flag) for flag in ("busy", "throttled", "skipped", "done")):
                        delay = max(delay, LOCAL_BACKOFF)
                except Exception:
                    errors += 1
                    delay = 5
                ready_at[index] = time.monotonic() + delay
            # Once stopping, continue collecting every outstanding response.
            # In particular, a late fatal response overrides an earlier zero.
    print(f"{label} responses={responses} errors={errors}")
    if fatal:
        print(f"::error::{label} rejected, business-date mismatch or terminal delivery failure; server review required.")
        return 1
    if no_holiday:
        print("Holiday complete: documented no-holiday result; nothing to send.")
        return 0
    # Verification happens after all deliveries joined. It is read-only and may
    # run after the sending deadline; no additional sends are ever scheduled.
    try:
        code, progress = request(base, key, batch_path, timeout=15)
        if complete(code, progress, date, kind):
            print(f"{label} complete: matching ledger remaining=0.")
            return 0
    except Exception:
        pass
    print(f"::error::{label} completion unverified or pending; server watchdog must recover within its window.")
    return 1


def run(base, key, date):
    # Both phases share one 55-minute budget, not 55 minutes each.
    deadline = time.monotonic() + min(RUN_SECONDS, window_seconds(date))
    digest_result = run_phase(base, key, date, "digest", deadline)
    if digest_result:
        print("Holiday not started: digest completion is not confirmed.")
        return digest_result
    print("Digest confirmed complete; starting independent holiday phase.")
    holiday_result = run_phase(base, key, date, "holiday", deadline)
    if holiday_result:
        print("::warning::Digest remains complete; holiday stage is pending or unverified.")
    return holiday_result


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--date", default="", help="Tehran business date YYYY-MM-DD")
    args = parser.parse_args(argv)
    key = os.environ.get("WORKER_ADMIN_KEY") or os.environ.get("ADMIN_KEY", "")
    base = os.environ.get("BASE", "https://sobhansamadi.mehdifx21hoseini.workers.dev").rstrip("/")
    url = urlsplit(base)
    if not key or url.scheme != "https" or not url.netloc or url.username or url.query or url.fragment:
        print("::error::Missing admin key or invalid HTTPS worker base.")
        return 1
    try:
        date = select_date(args.date)
    except ValueError:
        print("::error::Invalid business date; expected YYYY-MM-DD.")
        return 1
    return run(base, key, date)


if __name__ == "__main__":
    raise SystemExit(main())
