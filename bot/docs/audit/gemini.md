# Gemini and prompt audit

## FAQ integration

- In `askFaq`, set `const deadline = Date.now() + 14500` before database work. Pass `{ deadline }` as the third argument of `embedQuestion(env, retrievalQuery, { deadline })` and fourth of `generateAnswer(env, systemPrompt + guidance, question, { deadline })`. Both arguments are optional. The shared absolute deadline leaves 1 second before the 15.5 second support timeout.
- Pass up to four selected turns through `upd.history` as `{ ai_history: [{ q, a, at }] }` or its JSON string. Keep the original question for generation. Omit profile fields including names and IDs. Keep voice guidance restricted to reviewed local excerpts. No change to the string prompt interface is required.
- Filter matched IDs against selected rows before logging or citing. Apply answer confidence and evidence checks in FAQ. Rejected requests and malformed model responses throw for the existing unavailable path.

## Evidence and changes

The shared FAQ caller now passes the deadline and selected history, omits the Telegram profile and calls its own answer validator. The integration test also checks the actual request bodies using a mock transport.

- The original upper bound was 8 seconds for embedding plus 25.7 seconds for generation and retry delay. That exceeded the support race by 18.2 seconds. Query embedding now gets at most 2.4 seconds and generation gets at most 12 seconds, both capped by the remaining shared budget. Invalid query vectors return null for lexical retrieval.
- The model names, temperature 1.1, embedding dimensions and provider safety settings remain unchanged. A missing primary model or FAQ timeout goes directly to the alternate. Other transient failures allow at most three total attempts, honoring Retry-After within budget. Invalid requests, safety stops and malformed output fail closed. HTTP status remains available without exposing provider bodies. Image and voice paths still make one request each.
- The first text part could be private reasoning, incomplete JSON or a parseable fragment of a blocked response. The shared parser checks prompt and candidate blocks, accepts STOP or omitted finish reasons for compatibility and joins visible parts. FAQ fields are type checked before routing. Negative temporary source IDs remain available for evidence checks.
- Previously two raw turns and Telegram names could enter system instructions. Up to four selected exchanges now travel in the first user part, with the current question last. Only question and answer text cross that boundary. The prompt retains the approved Persian style, price, licensing and V3 rules and clarifies when to ask a single follow-up. Common identifiers and credential patterns are masked before FAQ generation and query embedding.

## Offline verification and limits

`node --import ./test/grammyWeb.register.mjs --test test/geminiAudit.test.mjs`

The first ten synthetic regression tests failed on the original code and passed after the changes. Eight additional checks passed, including a Persian follow-up through the shared context selector. Final result was 18/18 with mocked fetch. No live model, production data or external messages were used.

The timeout allocations are engineering budgets, not measured provider latency. Masking cannot detect all identifiers in free text. Prompt rules and structural validation cannot establish factual accuracy or prevent every injection. Model availability, token usage, naturalness, policy compliance on real traffic and resolution rates remain unverified. These tests cover the Gemini boundary, not the full webhook or delivery path.
