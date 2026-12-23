# Knowledge retrieval audit

## Offline results

The two retrieval files initially matched the supplied originals byte for byte. The baseline uses those originals with the same fixtures and source sync. Each of 32 synthetic Persian questions has one target identified by its complete category, question and answer. Hit counts measure whether that source appears within the first K results. The cases helped tune the lexical changes and are regression examples. They cannot estimate live resolution, escalation or answer correctness.

| Corpus | First place | Top 3 | Top 15 |
| --- | ---: | ---: | ---: |
| Bundled sources, original | 14/32 | 24/32 | 29/32 |
| Bundled sources, revised | 29/32 | 32/32 | 32/32 |
| SQLite sync with default sections, original | 14/32 | 21/32 | 28/32 |
| SQLite sync with default sections, revised | 27/32 | 31/32 | 32/32 |

The synced top-three hit rate rose from 65.6% to 96.9%. The broker support contact target ranked fourth. The three missed bundled targets recovered at rank one were Risk Free, Trail TP and Half in Persian transliteration. On original question wording, first-place ID matches rose from 179/181 to 181/181. Six zero-signal probes each returned the first 15 rows before and zero rows after. These tests use no embeddings except small fabricated vectors in isolated behavior checks. An unrelated question with overlapping terms or a positive cosine can still retrieve irrelevant evidence.

## Source decisions

- The archived CRM seed contains 223 entries. Sync retires 96 old expert entries, leaving 127 entries including courses, psychology, mentoring, registration, licensing, calendar, announcements, broker and transfer guidance. The prior broad expert filter also hid a general MetaTrader policy about buying signals or ready-made robots. Exact matching against the non-retired seed restores this policy without admitting an edited product claim.
- The 41 bundled V3 manual entries remain authoritative for product behavior. An exact mirror match retains its ID and vector. Otherwise the existing negative-ID fallback supplies the current manual. Spaced product names now enter the stale-product filter. Video and platform-specific technical imports remain supplemental. See [product evidence](ssprox.md) for version limits.
- Only 13 of the 38 approved answers are KB candidates. An approval category alone previously admitted outdated or follow-up text. Require exact current copy for that category. Omitted or changed approved entries stay out of retrieval until reconciled, respecting intentional removals. Direct approved routing is unchanged.
- The offline sync added 28 default sections for 209 active mirror rows. Both revisions exclude two expert-related sections, the introduction and post-delivery broker notice. Effective rows rose from 206 to 207. No exact duplicate triples appeared in this clean sync. A fixture verifies duplicate collapse, preferring a row with an embedding. Distinct answers and source categories remain separate. Blank and incomplete answers no longer occupy ranking slots.
- The mirror omits origin and pin metadata. It cannot resolve competing general answers by revision. Check pinned edits, current contacts, payment terms and release-specific imports against authorized sources before rollout. The seed version in source.js includes the manual version and count and approved copy, but omits general seed contents. A general seed change needs explicit sync or version handling. No live freshness, current announcements or account-specific facts were verified.

## Cache and ranking

The old singleton could return a different database's rows for 120 seconds. Cache completed indexes by DB binding in a WeakMap. Invalidation replaces the map so a pre-sync read finishing late cannot overwrite fresh data. Other isolates retain the existing two-minute expiry. Binding identity changes can reduce cache hits. Malformed vectors fall back to lexical retrieval.

BM25 now recognizes common spacing, plurals, platform numbers and transliterated control names. Each distinct question term gets one extra occurrence. Shared normalization, hybrid weights, technical alert matching, threshold and 15-row limit are unchanged. Weak positive evidence remains eligible when nothing clears the threshold. An empty selection uses the existing empty-evidence prompt path.

## Verification and rollback

Run from the bot directory with Node 24. Missing-key notices from the offline sync are expected. The nine focused files run in the full regression suite.

```bash
node --import ./test/grammyWeb.register.mjs --test test/{kbAudit,kbSsprox,ssproxV3Knowledge,videoKb,approvedAnswers,contextAudit,ssproxAudit,expertV3,tradingHelp}.test.mjs
```

For rollback, restore the previous kb.js and retrieval.js together. No schema, source content or persisted vector changes are required.
