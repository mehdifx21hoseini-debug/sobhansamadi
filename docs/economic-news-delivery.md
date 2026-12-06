# Morning economic news delivery

All business dates and the delivery window use Asia/Tehran. Cloudflare's five-minute cron requests a calendar refresh at 07:15, prepares one immutable dated payload at 07:25 (on a later tick after the refresh request), and dispatches the digest at 07:30. Payloads omit relative countdowns and carry an absolute update timestamp. The 09:00 recovery dispatch remains available. GitHub's unreliable schedule trigger was removed from the digest workflow.

The driver runs eighteen HTTP workers over six atomic claim shards. All economic deliveries and the fast broadcast share one atomic Telegram pacing clock; broadcast groups reserve their full message cost. Telegram retry_after pauses use the maximum existing deadline and cannot be shortened by another worker. Ordinary broadcasts yield to morning news and imminent important-event alerts. An unavailable private recipient is retired without repeatedly stopping all recipients; membership verification errors remain fail-closed and retryable.

A successful HTTP response, an empty shard, or the end of a loop is not completion. The driver requires the matching date/kind batch ledger with numeric remaining=0. After the digest, bank-holiday notices use the same bounded run/window and their own ledger. A documented no-holiday result is a successful skip. The shared run deadline is 55 minutes; pending work causes a failed workflow, not a false success. Requests are bounded by the remaining run/window time.

No forced or scheduled digest/holiday send can start before 07:30, at/after 10:00, or for another date. The watchdog retries dispatch, records operational state under econ_morning_DATE, alerts the owner if there is no verified progress by 07:35, and warns about known remaining recipients at 08:00. At 10:00 unknown/incomplete delivery is marked expired and reported; it is not replayed overnight. Owner notifications still require channel membership.

Authenticated operations:

- GET /admin/econ-morning?date=YYYY-MM-DD&preview=1: read-only metadata and a preview. This does not freeze a payload or claim recipients. The prepared hash is included when available.
- POST /admin/econ-maintenance: run the current-time watchdog without overriding its window.
- POST /admin/econ-digest?date=YYYY-MM-DD&shards=6&shard=N: bounded claimed delivery. force does not bypass the window.
- GET /admin/batch?kind=digest&ref=YYYY-MM-DD: durable aggregate progress.

Deployment does not rewrite the corrupted 2026-12-02 historical ledger or replay messages. That ledger contains the previous late run; it does not retain enough per-recipient body history to safely infer who needs a correction without risking duplicate messages. A new business date receives a clean payload and ledger.

07:30 is the dispatch time, not a guarantee of delivery to every recipient at that second. Telegram limits, member checks, network latency and GitHub runner availability still apply; the watchdog makes missed targets visible.

## Independent worker refill (December 6 follow-up)

The original eighteen-request round barrier delayed all workers until the slowest response and applied local busy backoff to the entire pool. Delivery slots now refill independently across the same eighteen workers/six shards, while a separate progress future verifies the aggregate ledger. Ordinary busy/throttled backoff stays local; Telegram retry_after still extends one shared monotonic pause. The server's existing 20-message/second global clock is unchanged.

Workflow output is unbuffered and logs only dated aggregate progress. In-flight delivery and progress requests are joined before final verification; a late fatal response overrides an earlier zero. A closed ledger with failed deliveries does not report successful completion. Temporary Telegram errors, malformed success responses and wrapped 5xx keep recipients pending instead of silently consuming them.

If a late warning was sent, verified completion produces one follow-up to the owner, with successful/blocked/nonmember/failed counts and the recorded verification time. Failed notices remain retryable without resending the digest. The 08:00 warning is preserved.

The December 6 audit found a 07:30 start and approximately 08:08 completion: 19,520 sent, 18 blocked, 1,204 nonmembers, zero remaining and zero failed. No blind resend was performed. A controlled synthetic benchmark showed similar performance at low latency and improvements up to 1.79x with long-tail latency; these are not guarantees of production delivery time.
