# Channel posts → bot subscribers, from Telegram

Owners use `/broadcast` in a private chat with `@SobhanSamadiAcademy_bot`, then send their own text, forward an original channel post, or paste its public/private message link. The optional **Direct text** and **Channel forward** buttons select an explicit input mode; direct text mode treats even a Telegram post URL as literal text. For a channel source, the bot checks that the source is a channel and it is an administrator, forwards a preview to the owner, and shows an explicit final confirmation button. Direct text uses `sendMessage` with the original Unicode text, Telegram entities and link-preview options; preview and final delivery use the same path, without menu link rewriting or a forward attribution. **Receiving a post, publishing a channel post, deploying code, and creating a draft do not broadcast.**

Confirmation atomically snapshots positive, unblocked IDs in `user_state`. Users must have previously started the bot; channel membership alone never permits private bot messages. Only one running/paused campaign is allowed. Only its creating owner can confirm, pause, resume or cancel it. All owners must pass the existing mandatory channel-membership gate. Certificate-only administrators have no broadcast access.

`/broadcast_status` shows delivery totals and report/pause/resume/cancel buttons. `/broadcast_cancel` exits post selection, not an already running campaign. Pausing can leave one Telegram request in flight. Cancelling stops remaining deliveries; it does not delete delivered messages. Each run sends one direct text message or forwards one standalone channel message; direct media upload and album forwarding as a group are not implemented. Deleted/protected/inaccessible source messages pause the campaign.

## Delivery and recovery

After confirmation, Cloudflare `waitUntil` starts a small batch immediately and dispatches `telegram-broadcast.yml`. The single Actions driver drains six recipients per request, serially paced, and hands off after 100 minutes. Pacing now uses a 50ms minimum interval per recipient attempt, counting elapsed database/API time instead of adding 100ms after every result. The driver no longer adds a second fixed 200ms sleep after productive batches. Only one driver sends at a time; no concurrent-recipient flood or paid-broadcast option has been enabled. These remove overhead but are not a measured or guaranteed audience throughput. The five-minute Worker cron recovers confirmed running jobs and provides a small fallback batch if dispatch is unavailable. GitHub runner availability can delay sustained sending; immediate completion for every recipient is not guaranteed.

D1 stores recipient snapshots in JSON chunks of 24, with per-recipient status/message IDs and reconciled counters. This limits index writes and table scans compared with one queue row plus several indexed updates for every user. A persisted campaign lease prevents competing invocations from delivering the same work. A repeated confirmation does not extend the original audience.

Every direct text delivery or forward checks current required-channel membership, without a positive cache. Leavers are skipped, not marked blocked. Membership API failures retain pending work. Telegram `retry_after` is persisted and shared with the existing economic sender. There is no attempt to bypass flood waits and no paid broadcast or Stars spending.

Telegram has no idempotency key for forwards. If a request times out, or execution dies with a recipient in `sending`, it is recorded as `uncertain` and is not automatically resent. This avoids silently duplicating a possibly delivered message. A crash after a recorded delivery but before updating counters is reconciled from the chunk on recovery. Counts mean Telegram accepted delivery, not that a person viewed the post.

The driver prints only aggregate status. It does not print post text, recipient IDs, message IDs or keys into public Actions logs. Its POST drain endpoint requires the existing admin key. `GET /admin/telegram-broadcast` is a read-only authenticated deployment/status check and exposes only aggregate campaign states and dispatch configuration presence.

## Validation

`node --import ./test/grammyWeb.register.mjs --test test/*.test.mjs` from `bot/` includes real SQLite queue tests for authorization, final confirmation, immutable snapshots, single active run, leave/block outcomes, flood waits, timeout ambiguity, leases, counter reconciliation, pause/resume/cancel and source preflight. The six-recipient drain is checked below the 50-query Worker budget. Existing membership, sender and Worker budget tests remain required.


## Paid delivery constraints checked 2026-11-30

The official FAQ (https://core.telegram.org/bots/faq#how-can-i-message-all-of-my-bot-39s-subscribers-at-once) requires at least 100,000 Stars balance and 100,000 monthly active users to enable paid broadcasts. Successful messages above the free allowance cost 0.1 Stars each. This bot currently has approximately 24,000 recorded users, so this is not presently available on the documented eligibility rules. `sendMessage` and `copyMessage` expose `allow_paid_broadcast`; `forwardMessage` does not. No spending or payment setting is enabled by this change.

The forward/text mode fields are additive migrations. Existing channel drafts, active snapshots, counters and delivery outcomes retain their previous meaning. The `forward` default keeps older jobs functional.
