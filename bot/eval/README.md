# Offline support evaluation

Use Node 24, the installed bot dependencies, and a fresh private directory **outside** the checkout. Run this only with trusted source trees and anonymised input. The test process supplies SQLite in memory and rejects fetch calls. Neither API credentials nor a real bot are required. The fixture loader and dry-run command must never receive a production binding.

The input is a JSON array, ordered by UTC timestamp. Provide a random conversation alias in `u` scoped to one acquisition window, UTC ISO timestamp `t`, anonymised question `q`, anonymised previous system answer to that question `a`, boolean `human`, string `reason`, optional `vote`, optional logged `intent` and optional three-digit reviewed Academy answer `ref`. Attach reference labels independently of model output. Drop private details in both questions and answers before export. Represent contact-only messages with explicitly fictitious handles. Never put a transcript, alias crosswalk or ledger in Git.

Example using the candidate's evaluation tools from its `bot` folder. Each bot tree must have its own dependencies available. The output filenames must be unused.

```bash
node --import ./test/grammyWeb.register.mjs eval/replay.mjs "$BASE_BOT" "$PRIVATE/sample.json" "$PRIVATE/before.json"
node --import ./test/grammyWeb.register.mjs eval/replay.mjs . "$PRIVATE/sample.json" "$PRIVATE/after.json"
node eval/compare.mjs "$PRIVATE/before.json" "$PRIVATE/after.json"
```

The runner rejects missing aliases, invalid dates and missing human flags. Check row order externally. The comparison checks common fields for alignment, without persisting user text or a reversible fingerprint. It exits unsuccessfully on a lost reference, missed route, failed response or duplicate text reply. A difference in handoff counts on unlabelled messages needs review, even if the command passes.

## Reading the ledger

- `topic` is a heuristic candidate. `ref` and `known` distinguish reviewed guides, context rules, human follow-ups and unverified intent. `prior` counts prior logged turns in the same 30-minute thread. `followup` measures selector activation in the probe, including shortcuts that may never call the model.
- `logged`, `blank`, `review`, `unavailable` and `loggedRoute` relate to recorded behavior. `loggedIntent` compares exact category labels across versions and is unsuitable for measuring semantic intent accuracy. A mismatched category or answer may simply be a paraphrase. Missing model traces, outcome and policy labels are null.
- `hit` is a separate lexical top-15 probe against the bundled corpus, including the manual and reviewed KB candidates. An approved shortcut can bypass retrieval. `observedRetrieval` remains null without an actual retrieval trace.
- `replay` is the response class returned through the FAQ handler. `intro` denotes a reply before creating a new FAQ row. `route` checks human versus nonhuman only. `intentMatch` compares the routed category to the reviewed category. `exact` requires the full approved answer inside the reply after normalizing punctuation, spacing, digits and case. This checks coverage, not additional claims. `directReferenceCoverage` applies only to knowledge questions.
- `unnecessaryReview` means an older handoff whose current reviewed route is nonhuman. `action` suggests routing, source review, reliability work or new labelling. It never writes to the knowledge base.
- Each turn uses the historical prefix, up to six questions and answers. It does not recursively feed candidate responses to later students. There is no reconstruction of phone gates, callback clicks, lesson state or unlogged messages. An intro, an unavailable message, an escalation and a clarification can all count as one text reply. The script makes no claim about Telegram delivery.

For a separate deployment trial, sample both routine replies and escalations. Use blinded review of intent, evidence, complete answer, safe routing and outcome per case. Authorize new gold labels offline, rerun both trees on a frozen holdout and keep the training examples separate. Track model and source version, timeout incidence, token counts, latency percentiles and explicit resolution feedback in staging. No vote or confidence value is a resolution label.
