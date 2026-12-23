# Conversation context

## Findings from the main snapshot

- `membershipGate` limits the normal path to private chats. Both `freeText.js` and the FAQ flow use `answerQuestion`, with `getUserState` keyed by Telegram user ID. CRM lead detail also reads `temp_data.ai_history`. Starting support clears that state.
- Support stored two turns, independently of FAQ's returned history. The prompt took the last two without checking age or relevance. Both embedding and ranking used the literal question alone. A short reply could lose the original issue while an unrelated question still carried old answers.
- Approved and trading shortcuts consult only the latest user turn for up to 30 minutes. SpotPlayer and lesson guidance use separate state. The helper does not alter those decisions.

## Integration

Both support entry points filter the same bounded history through `historyForSupport`. The shortcut retains only recent FAQ turns when reopening support. The FAQ uses `buildTurnContext` for evidence selection and the original question for generation. A repeated subject can bind the immediately preceding turn, with guards against platform, account direction, course and error code conflicts. Earlier unrelated turns require an explicit reference.

## Behavior and evidence

Up to six masked turns younger than 30 minutes are eligible, with 384 question and 512 answer UTF-16 units per turn. Invalid or future records break continuity. Up to four distinct turns preserve the issue, platform, device and recent progress. Only explicit references to a matching subject can cross topics. Retrieval adds recognized user terms only. An assistant's platform question may identify a short reply as a clarification but cannot supply search terms. A match never authorizes an automatic response.

Ran `node --import ./test/grammyWeb.register.mjs --test test/contextAudit.test.mjs` locally. All 11 tests passed. The seven requested follow-ups and the three additional device, error and platform cases retained relevant context. A synthetic two-row keyword fixture put the intended article second for the literal question and first with context. The prompt test confirmed four relevant turns remained separate from policy instructions.

## Limits

These are synthetic checks of selection, lexical ranking and prompt construction. No live calls, historical accuracy estimate or end-to-end delivery test. Matching is conservative for unfamiliar phrasing, mixed subjects and messages over 160 units. State resets and expiry lose context. Masking common identifiers cannot anonymize arbitrary prose. The time limit controls eligibility and pruning on write, not deletion of idle database rows. Support originally saved answers before delivery, so their presence alone cannot prove receipt.
