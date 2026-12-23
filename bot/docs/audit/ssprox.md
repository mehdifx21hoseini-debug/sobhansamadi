# SSProX engineering and support audit

## Decision and evidence boundary

Use the V3 guide for student-facing controls and describe order status conditionally. The available MQL source identifies itself as **2.0**. Its execution paths differ materially from the V3 manual. This audit changed bot replies only. It establishes no V3 binary defect, fix, compatibility guarantee or trade outcome.

The audit used the bot tree at `073a0ba`, local release manifests and documentation. No commercial product file was changed, compiled, loaded or traded. Neither MetaEditor nor Wine was on PATH.

## Source inventory and priority

1. The release pair referenced in `src/content/expertRelease.js` matched local R2 manifests by SHA-256. A cached Telegram file or live object was outside this verification.
2. Use the V3 guide, 41 built-in guide entries and version-specific educational material to explain current controls. Technical supplements have to agree with the documented platform and release. Their presence in the production mirror is unverified.
3. The available MT4 and MT5 code explicitly identifies as V2. The detailed static analysis remains outside the public repository. Do not copy V2 settings into the current product answers.
4. Before release sign-off, the product team should test partial closes at minimum size, volume rounding on nondecimal steps, existing protective stops, simultaneous equal-priced positions, fills versus request acceptance, history availability, restart recovery and session timing with matching V3 sources in an isolated simulator. Do not infer a V3 defect from this checklist.

## Bot fixes and support decisions

The FAQ runs reviewed answers before retrieval. Existing generic startup and order matchers could recommend replacing the EA for a failed button, platform rejection or permission error. Relevant manual rows could therefore be bypassed even with the model available. The bot now consults targeted facts before generic replacement, preserves approved and human routes, and retains the Dow contract check for explicit order errors.

| Topic | Customer-facing rule and evidence |
| --- | --- |
| Error codes | Match normalized digits with error context. MT4 130–134 and 4109 differ from MT5 return codes. MT5 10026 is server permission and 10027 client permission. See built-in CODE-MT4/5 rows and SX3-SEND-006/007/010/011. |
| Ambiguous execution | Ask for platform on 10010. Accept a recent platform-only answer or recent context from the last user question within 30 minutes. MT4 can use 10010 internally for error. MT5 denotes partial completion. For ambiguous outcomes verify Trade and History before any repeat. Never infer a live position. |
| Account modes | Guide p. 27 and SX3-ACCOUNT-001/002 restrict MT5 P-Launch and Half to hedging. An active order or position on the symbol blocks a new netting market entry through this panel. |
| Risk and exit controls | Guide pp. 15–20, 30–31, 36–40 cover equity, account currency, lot floors, break-even costs, manual R steps and odd-size partial exits. Explain mechanics without recommending an entry, stop or volume. |
| Pending and TP | Guide pp. 24–27, 33–34, 59 and SX3-INPUT-003 distinguish chart lines from broker state. Market uses Target R. Pending uses InpRiskReward floored to tenths with minimum one. TP:On after entry does not retrofit an existing trade. Removing drawn lines does not cancel a registered order. |
| Chart and recording | Guide pp. 44–54 places timer and sessions under Tools and recording under Journal. Check connection, timeframe, display position and recording state. Do not expose V2-only input names as V3 controls. |

## Verification and limits

Run only `node --import ./test/grammyWeb.register.mjs --test test/ssproxAudit.test.mjs` from the bot directory. The first run before implementation passed 0 of 23 deliberately selected regression groups. After changes all 23 passed. The expanded suite passed 25 of 25, including additional code mappings, fallback and policy integration. The negative group checks that product handlers abstain while allowing a separate policy or human response. These synthetic tests exercise local FAQ routing with no model key. They do not measure production accuracy, actual customer resolution, retrieval quality, broker behavior or compiled execution.

The changes are confined to expertHelp.js, tradingHelp.js, ssproxFacts.js, ssproxAudit.test.mjs and this note. No ingestion or schema change is needed. The source matched to R2, independent MetaEditor builds and controlled broker simulation remain outstanding. Use this evidence for support staging and regression review only.
