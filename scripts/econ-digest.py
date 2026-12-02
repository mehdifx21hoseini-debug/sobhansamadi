#!/usr/bin/env python3
"""Bounded digest drain. Cloudflare owns scheduling, dates and atomic claims.

Only aggregate, numeric progress is logged. A successful drain response is not
proof of completion: only the matching date's durable ledger can prove that.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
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
    value = body.get("retry_after", body.get("parameters", {}).get("retry_after", 0))
    try:
        value = float(value)
        return math.ceil(value) + 1 if math.isfinite(value) and value > 0 else 0
    except (ValueError, TypeError, OverflowError):
        return 0


def complete(code, body, date, kind="digest"):
    batch = body.get("batch", {})
    return (code == 200 and body.get("ok") is True and
            batch.get("kind") == kind and batch.get("ref") == date and
            type(batch.get("remaining")) is int and batch["remaining"] == 0)


def run_phase(base, key, date, kind, deadline):
    if kind not in ("digest", "holiday"):
        raise ValueError("Invalid phase")
    label = kind.capitalize()
    if not window_seconds(date):
        print(f"::warning::{label} refused: outside today's Tehran 07:30–10:00 window.")
        return 1
    batch_path = "/admin/batch?" + urlencode({"kind": kind, "ref": date})
    rounds = 0
    # Exiting this context waits for every in-flight response, including failures.
    with ThreadPoolExecutor(max_workers=WORKERS) as pool:
        while time.monotonic() < deadline and window_seconds(date) > 0:
            remaining_time = min(deadline - time.monotonic(), window_seconds(date))
            if remaining_time < 3:
                break
            timeout = min(240, max(1, remaining_time - 2))
            try:
                code, progress = request(base, key, batch_path, timeout=timeout)
                if complete(code, progress, date, kind):
                    print(f"{label} complete: matching ledger remaining=0.")
                    return 0
            except Exception:
                pass  # A failed progress read never means completion.
            if time.monotonic() >= deadline or not window_seconds(date):
                break
            futures = []
            for index in range(WORKERS):
                timeout = min(240, deadline - time.monotonic() - 2, window_seconds(date) - 2)
                if timeout <= 0:
                    break
                path = f"/admin/econ-{kind}?" + urlencode({
                    "date": date, "shards": SHARDS, "shard": index % SHARDS,
                })
                futures.append(pool.submit(request, base, key, path, "POST", timeout))
            delay, errors, fatal, no_holiday = 0, 0, False, False
            for future in as_completed(futures):
                try:
                    code, body = future.result()
                    delay = max(delay, retry_delay(body))
                    response_date = body.get("business_date", body.get("date"))
                    if response_date is not None and response_date != date:
                        fatal = True
                    if code in (400, 401, 403, 405, 409, 410, 422):
                        fatal = True
                    elif code != 200 or body.get("ok") is not True:
                        errors += 1
                    if (kind == "holiday" and code == 200 and body.get("ok") is True
                            and body.get("done") is True
                            and body.get("skipped") == "امروز تعطیل نیست"
                            and response_date in (None, date)):
                        no_holiday = True
                    # busy/throttled/done/skipped are not aggregate completion.
                    if body.get("busy") or body.get("throttled") or body.get("skipped") or body.get("done"):
                        delay = max(delay, 2)
                except Exception:
                    errors += 1
            rounds += 1
            print(f"{label} round={rounds} responses={len(futures)} errors={errors}")
            if fatal:
                print(f"::error::{label} rejected or business-date mismatch; recovery requires server watchdog.")
                return 1
            if no_holiday:
                print("Holiday complete: documented no-holiday result; nothing to send.")
                return 0
            if errors:
                delay = max(delay, 5)
            # A bounded sleep does not erase retry_after: the entire remaining
            # run is consumed if Telegram's wait extends beyond its deadline.
            wait_until = time.monotonic() + max(delay, 0.25)
            while time.monotonic() < wait_until:
                available = min(deadline - time.monotonic(), window_seconds(date))
                if available <= 0:
                    break
                time.sleep(min(30, wait_until - time.monotonic(), available))
    # Read-only final verification, never an extra send beyond the window.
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
