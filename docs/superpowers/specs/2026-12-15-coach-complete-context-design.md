# Coach: complete private context + intent-based updates — design

Date: 2026-12-15 · Status: awaiting owner approval (builder check pending)
Area: `src/ai/coach.ts`, `src/ai/actions.ts`, `src/ai/brokerSync.ts`,
`src/hooks/useLiveData.ts` (not expected to change), `src/views/CoachView.tsx`,
`tests/coach.test.ts` (+ new test files beside it)

## Intent and why

The owner wants the AI Coach to reason over the user's **complete** financial
picture — the full portfolio including the emergency reserve and every other
vault collection — and the **full expense history**, not only recent items, so
it can answer questions about old transactions ("what did I spend on Grab in
March?", "delete that wrong GrabFood charge from January"). The coach should
also be able to **update** the portfolio or expenses when the user intends it,
including when the user uploads a screenshot of a portfolio (HATA/StashAway/
broker app) — turning what the screenshot shows into proposed, confirmable
changes to real holdings.

Why it matters: today the coach's answers (and its write proposals) are
grounded in a deliberately tiny snapshot, so its advice caps out at
"last 30 days" generality and it literally cannot reference an old transaction
to edit or delete it. Making the coach see everything — while keeping every
write behind the existing confirmation card — turns it from a summarizer into
the user's actual finance operator.

## Goals

1. **Complete portfolio read.** Every investment account with value, deposits,
   cost and P&L; every holding with units, entry price, current price, value,
   cost and P&L; emergency-reserve lines in detail (which accounts/manual
   amounts back the cushion); plus budgets, recurring charges, liabilities and
   savings goals when present. All of it derived locally from the encrypted
   vault at question time.
2. **Full expense history, on demand.** Locally computed analytics over the
   entire ledger (monthly series, category totals, top merchants, income,
   largest transactions, coverage span) always available; the specific
   transactions a question refers to (matched locally by merchant / category /
   date / amount hints) included with their real ids — capped, deterministic,
   no embeddings, no new dependencies.
3. **Intent-based updates, confirm-first.** Existing action kinds
   (`add_expense`, `edit_expense`, `delete_expense`, `holding_patch`,
   `create_portfolio`) keep working and can now target matched old
   transactions. New: `add_holdings` (add one or more holdings to an
   **existing** account) and `sync_holdings` (one batch proposal — adds +
   patches — produced from a portfolio screenshot). Nothing is ever applied
   without the user pressing Apply on the confirmation card.
4. **Offline tier keeps up.** The $0 rule engine answers the most common
   history questions (merchant totals, month-vs-month, largest/oldest
   transaction) from the same enriched brief. Rules never propose actions
   (existing invariant).

## Non-goals / anti-goals

- No native LLM tool-calling loop in this iteration (Approach C, deferred —
  see Approaches). The marker/confirm-card mechanism stays.
- No silent or auto-applied writes, ever. No `delete_holding` in v1 (removals
  stay manual in the Portfolio UI); a screenshot sync may add and patch, never
  delete.
- No new dependencies, no hosted services, no backend (repo zero-cost rules).
- No vault schema change or migration: all reads use existing collections;
  new context fields are optional and additive.
- Anti-goal: dumping the raw ledger into every prompt. Token cost, weak-model
  grounding, and the BYOK privacy footprint all forbid it (Approach B).

## Constraints

- **Privacy invariant, consciously evolved.** Today `buildBrief` sends only
  aggregates ("No merchant-level ledger" — `coach.ts` CoachBrief doc). The
  owner now explicitly wants old-transaction-level answers. The new rule:
  aggregates and analytics always; merchant-level rows **only** the recent-10
  (existing) plus question-matched rows (capped). The prompt's
  "derived aggregates only" claim is replaced with accurate grounding rules.
  Nothing is sent anywhere except the user's already-configured LLM provider,
  same as today.
- **Provider matrix.** Platform relay (adacode), BYOK openai-compat, and the
  no-LLM rule tier must all keep working. Vision actions require a
  vision-capable provider; failure degrades to today's toast + rules answer.
- **Weak-model lesson (existing, hard-won):** the context pack is labeled
  markdown lines, not JSON, because small models follow it far more reliably.
  New sections keep that format and deterministic ordering.
- **Token budget.** Pack size stays bounded regardless of vault size; a
  synthetic 5,000-expense vault must produce a pack of roughly ≤4k tokens
  (asserted in tests by line/char budget).
- Existing test conventions: pure functions exported via `__test` where needed,
  `tests/coach.test.ts` patterns, happy-dom only where sessionStorage/DOM is
  required.

## Current state (measured, 2026-12-15)

- `CoachContext` already receives **all** expenses/accounts/holdings from the
  view; `buildBrief` then reduces them: `recentExpenses` = newest **10**
  (`coach.ts` slice), holdings as id/symbol/units/class/currency (no values,
  no entry/current prices, no P&L), accounts as names only, emergency as
  aggregates only (reserve/target/coverage/liquid/invested/line count).
  Spending facts: last-30-days total/pace/projection + all-time top category
  only. No monthly history, no merchants, no income totals, no budgets/
  recurring/liabilities/goals (not even passed in `CoachContext`).
- Actions: `create_portfolio`, `add_expense`, `edit_expense` (amount,
  currency, category, merchant, paymentMethod, note, date), `delete_expense`,
  `holding_patch` (symbol, assetClass, currency, units, entryPrice). Proposed
  via `[ACTION:{...}]` marker, validated in `parseAction` (categories
  threaded in), applied only from the CoachView confirm card via
  `applyAiAction`. Missing: adding a holding to an existing account; any
  holding-level extraction from a screenshot (broker screenshot sync today
  extracts **account-level** value/P&L/yield only, `brokerSync.ts`).
- Image attach exists end-to-end (compress → data URL → `coachAsk` images →
  vision LLM); the only portfolio write it can produce today is
  `create_portfolio`.
- `buildPortfolio` (`ai/portfolio.ts`) already computes per-account lines
  (value/cost/deposit/P&L/return) and per-holding lines (valueBase/costBase)
  — the enriched brief should consume **that**, not re-derive cruder math
  (today's `buildBrief` re-implements totals from `currentPriceBase`).

## Approaches considered

**A. Full local brain, compact pack, confirm-first writes (CHOSEN).**
Compute everything locally from the vault; send bounded, question-shaped
context; extend the existing marker/confirm machinery. Bounded tokens,
provider-agnostic, rules tier benefits, privacy proportional to the question.
Cost: the brief/pack/parser work is the bulk of the project.

**B. Full ledger dump every turn.** Rejected: token cost/latency grow with
history; weak models drown; full merchant ledger leaves the device on every
message including BYOK third-party keys — contradicts the existing privacy
design; still breaks silently when history outgrows the context window.

**C. Native tool-calling agent loop.** Rejected for now: tool-call support
varies across the relay/BYOK matrix; the $0 rules tier can't participate;
largest rewrite (transport, loop safety, cost caps). Revisit if/when the
platform relay standardizes tool calling — Approach A's local retrieval
functions are shaped so they can become tools later without rework.

## Design

### 1. Enriched brief (`src/ai/coach.ts`: `CoachBrief`, `buildBrief`)

`CoachContext` gains optional fields (view passes what exists):
`budgets`, `recurring`, `liabilities`, `goals` (vault collections, types in
`domain/types.ts`). Everything below is additive/optional so existing callers
and tests keep working.

New/extended brief facts (all amounts base currency, rounded like today):

- `accountsDetail`: per investment account — **effective** values from
  `portfolioPnl` (`insights/autoinvest.ts`), the same numbers the
  Dashboard/Portfolio screens show (broker-predicted value override when
  calibrated, capital from `initialDepositBase` or the contributions ledger):
  `{ id, platformName, accountType, valueBase, costBase, capitalBase,
  pnlBase, returnPct }`. `CoachContext` gains optional `contributions` so
  `buildBrief` can call it; without contributions it degrades to
  `byAccount` raw values. `netWorthBase` follows the effective total for
  consistency with the screens (existing tests reconciled in the plan).
  Pack P&L % per account is vs cost basis (`returnPct`), matching the UI.
- `holdingsDetail`: per holding — `{ id, accountId, accountName, symbol,
  assetClass, currency, units, entryPrice, price, valueBase, costBase,
  pnlBase, pnlPct, weightPct }` from summary lines (`HoldingLine.valueBase/
  costBase` + holding fields + quote price). Allocation sleeves included with
  their tracked value (cost/pnl null where the engine has none — present
  honestly, never invented).
- `emergencyLines`: from `computeEmergency` lines — kind (account/manual),
  name, valueBase each. Account items resolve to their account's live value.
- `spendingHistory`: over **all** expenses —
  `{ months: [{month 'YYYY-MM', spendBase, incomeBase}] (last 12),
    topCategoriesAllTime: top 5 [{name,totalBase,pct}] (excl. Income, as today),
    topMerchants: top 8 [{merchant,totalBase,count}] ,
    incomeAllTimeBase, incomeLast90Base,
    largest: top 5 single expenses [{id,merchant,category,amountBase,when}],
    coverage: { count, firstWhen, lastWhen } }`.
  Income = `category === 'Income'` rows (existing convention), spend excludes
  them; `baseAmount` is already base-converted at capture.
- `matchedExpenses`: result of §2 (replaces/augments today's recent-10 in the
  pack; both lists rendered, recent section stays for continuity).
- `budgets`, `recurring`, `liabilities`, `goals`: compact facts when present —
  budgets: per category period limit + spent-in-period (reuse
  `insights/budgets.ts` helpers if they fit, else local math on expenses);
  recurring: name/merchant, amount, cadence, next due; liabilities: name,
  balanceBase, min payment; goals: name, targetBase, currentBase, deadline.

### 2. Question-matched transactions (new pure helper in `coach.ts`)

`findRelevantExpenses(expenses, question, now): Expense[]` — deterministic,
no deps:

- Extract hints from the question text: merchant substrings (token overlap
  with `merchant`, case-insensitive), exact category names present in the
  text, amount numbers (match `originalAmount`/`baseAmount` within ~1%),
  date hints (month names, `YYYY`, "last month", "this month", "in March",
  "January 2024").
- Score rows (merchant hit ≫ category+date > amount > date only), keep
  positive scores, sort score desc then timestamp desc, cap at **25**.
- Hints come from the current question **plus the last user turn** in
  history (follow-ups like "delete that GrabFood charge" carry no merchant
  in the final message). Ordinal follow-ups ("delete the second one")
  resolve against the finder result for the previous user question.
- A specific month/year hint also yields an exact **period aggregate**
  (`{ label, totalBase, count }` over ALL rows in that period, not just the
  capped matches) — "spend in March 2024" is answered exactly even though
  the monthly series only carries 12 months. `coachAsk` injects matched
  rows + period aggregate into the brief before prompt/fallback use.
- No hints → empty (pack falls back to recent-10 only, as today).
- Pure and exported for tests; the view/engine calls it inside `buildBrief`
  path (brief needs the question — `coachAsk` already has it; thread it
  through `buildContextPack(brief, history, matched)` or bake matched rows
  into the brief inside `coachAsk` before prompt building — builder's call,
  keep `buildBrief(ctx)` signature backward-compatible for tests).

### 3. Context pack (`buildContextPack`)

New sections, same labeled-lines format, fixed order, every section capped:

- `## ACCOUNTS` — one line per account: name — value — deposits — P&L (pct).
- `## HOLDINGS` — one line per holding: id — symbol — account — units @entry
  → price — value — P&L (pct) — currency. (Superset of today's holdings list;
  ids retained for `holding_patch` grounding.) Pack renders the top 25 by
  value plus a "+N more not shown" line — unlisted holding ids are not
  coach-actionable (the Portfolio UI remains the path for them); portfolio
  **totals** are never truncated. Per-holding P&L uses the same scaled
  value the UI shows (`HoldingLine.valueBase` vs `costBase`).
- `## EMERGENCY LINES` — when present: name — kind — value each, plus target.
- `## SPENDING HISTORY` — coverage line ("1,248 transactions, Mar 2023 –
  Dec 2026"), income lines, 12-month series as one compact line per month,
  top merchants, largest transactions (with ids).
- `## MATCHED TRANSACTIONS` — the §2 rows, same line format as RECENT today.
- `## BUDGETS / RECURRING / DEBTS / GOALS` — only sections with data.
- Token guard: sections render in priority order (portfolio → accounts/
  holdings → emergency → spending history → matched → recent → categories →
  history); a char budget (builder sets from the ≤4k-token target) truncates
  the *lowest-priority detailed lists* first (matched rows shrink, never the
  account/holding totals). Deterministic: same input → same string.

Prompt wording updates (`coachSystemPrompt`): replace "derived aggregates
only — NOT the raw ledger" with accurate rules: spend answers for any period
from SPENDING HISTORY; old-transaction specifics only from MATCHED/RECENT
rows; never invent ids; accounts/holdings ids in snapshot are the only valid
action targets (extended list).

### 4. Writes — existing kinds grounded deeper

- `edit_expense` / `delete_expense`: targets may now be any id in MATCHED or
  RECENT or SPENDING HISTORY largest list. `parseAction` unchanged (validates
  id shape/existence? — today it validates fields; existence is grounded by
  prompt + apply-time lookup; keep that contract, extend id lists in pack).
- `holding_patch`: unchanged; pack now shows current units/entry/P&L so
  patches are grounded in real numbers.

### 5. Writes — new action kinds (`src/ai/actions.ts`)

Validation style mirrors existing kinds (strict shapes, enum checks, category
resolution, numeric guards). `parseAction` gains the accounts it needs the
same way categories are threaded today (options, backward-compatible).

- **`add_holdings`** — `{ action:'add_holdings', accountId, holdings:
  ProposedHolding[] }` (reuse `ProposedHolding`). Parser rejects unknown
  accountId. `applyAiAction` adds each via `ActionStore.addHolding`
  (existing account path). Confirm card lists account + each holding line
  (symbol, units, entry, currency) before Apply.
- **`sync_holdings`** — `{ action:'sync_holdings', accountId,
  adds: ProposedHolding[], patches: [{targetId, patches: HoldingPatch}] }`
  for screenshot syncs: one confirm card showing every add and every
  old→new patch (units/entry price). **No deletes in v1.** This kind is
  produced **only by the local screenshot diff (§6)** — it is deliberately
  NOT in the LLM marker contract, so hallucinated units/entry values from a
  free-form model reply can never become a sync proposal. Applier loops
  `addHolding` / `updateHolding`, reuses `create_portfolio`'s same-symbol
  lot-merge (weighted-average entry, idempotent re-apply) for adds, and
  finishes by clearing the account's stale calibration
  (`brokerValueBase` + `navFactor` via `updateAccount`, mirroring the
  manual Portfolio UI) so synced holdings aren't double-scaled or hidden
  behind the old broker value. `calibHistory` is kept as history.
  `add_holdings` adds get the same calibration clear (adds via
  `store.addHolding` already clear `brokerValueBase`; the applier clears
  `navFactor` explicitly). `ActionStore` gains `updateAccount`.
- `ACTION_CONTRACT` gains shape 6 (`add_holdings`) only, with the grounding
  rules (ids only from snapshot; ambiguous symbol match → ask one clarifying
  question, as today).

### 6. Screenshot → holdings sync (`brokerSync.ts` + coach glue)

New `parseHoldingsScreenshot(cfg, imageDataUrl, accounts, holdings,
baseCurrency, transport?)` modeled on `parseBrokerScreenshot` (strict JSON,
fenced-JSON stripping, row validation, injectable transport like
`coachAsk`'s): extracts per-row `{accountName, symbol, assetClass?, units?,
entryPrice?, totalCost?, currentPrice?, totalValue?, currency}` — every
field optional, because real holdings screens show different subsets.
Local pure diff `diffHoldingsAgainstScreenshot(currentHoldings,
extractedRows)` (placement in `brokerSync.ts` or `actions.ts` — builder's
call) applies these settled rules:

- **Single-account v1.** Rows are grouped by matched account
  (`matchBrokerAccount` score ≥ threshold, as today); the account with the
  most matched rows is the sync target. Rows for other/unmatched accounts
  are **reported as skipped** in the summary text — not a whole-sync
  fallback, and never guessed into an account.
- **Allocation sleeves are excluded.** Holdings with `isAllocation` are
  never matched/patched (their value rides allocationPct × deposit ×
  price-scale; units/entry patches are inert, and robo screenshots show %
  not units). Sleeve accounts sync through the existing calibration flow.
  Summary text says sleeves were left untouched.
- Match holding by accountId + normalized symbol (`baseCoin` from
  `marketData.ts` for BTCMYR-style names).
- Field derivation for adds (shown line-by-line on the confirm card, so a
  wrong inference is visible before Apply): `entryPrice` = explicit
  avg-buy, else `totalCost ÷ units`, else extracted `currentPrice`
  (P&L starts at 0, stated in the summary); extracted `currentPrice` is
  stored via `addHolding`'s `currentPriceLocal/Base` inputs when present;
  `assetClass` inferred from account type + symbol maps
  (crypto wallet → crypto, robo → etf, broker → equity-us/known maps),
  rows whose symbol+units can't be resolved are skipped and reported.
- Matched → `holding_patch` proposal when units/entry differ (> rounding
  epsilon); unmatched screenshot row → add entry; holdings absent from
  screenshot → **untouched** (never proposed for delete).
- Trigger: image attached in Coach with sync/update intent keywords
  ("sync", "update", "match", "screenshot", "import", "current portfolio"…)
  or an attached image with empty text. **Extractor runs first and is the
  only vision call on this path** (no double vision spend): rows → diff →
  one `sync_holdings` proposal returned by `coachAsk` with a plain-words
  summary (adds/patches/skipped/sleeves-untouched). No usable rows →
  fall through to the normal `coachAsk` image path (LLM may propose
  `create_portfolio`). Extractor failure (non-vision provider, unparseable)
  → existing degraded path: toast + rules answer, image still in thread.

### 7. Rules tier (`coachFallback` intents)

Add/revise intents over the enriched brief (regex style as today):
merchant history ("how much at GrabFood", "spend at …"), period spend
("last month", "in March 2024" — using monthly series), largest expense,
income totals. Answers stay grounded in brief numbers only. No actions from
this tier (invariant preserved).

### 8. View glue (`CoachView.tsx`)

- Pass the new collections into `ctx` (budgets/recurring/liabilities/goals
  from vault; they are optional fields, older vaults unaffected).
- Confirm card renders `add_holdings` / `sync_holdings` (account name,
  per-line adds, old→new patch diffs) reusing existing card shell/styles.
- Disclaimer footer copy updated for accuracy: the coach now also sends
  question-matched transaction rows to the configured provider (owner
  decision, Risks) — wording adjusted, same one-line placement.
- `applyAction` store surface already exposes everything needed
  (`addHolding`, `updateHolding`, getters); extend `ActionStore` only if a
  getter is missing.

## Testing

- `buildBrief`: accounts/holdings detail populated from a fixture portfolio
  (values/P&L add up), emergency lines present, spending-history aggregates
  over a multi-year fixture (monthly series, merchant totals, income,
  coverage), optional sections absent on empty vault.
- `findRelevantExpenses`: merchant/category/date/amount hints each retrieve
  the right old row; no-hint question returns []; cap respected; ordering
  deterministic.
- `buildContextPack`: section order fixed; 5,000-expense fixture stays within
  char budget; matched rows carry ids.
- `parseAction`: `add_holdings` accepted with known accountId, rejected with
  unknown; `sync_holdings` shape validated (bad patch field rejected).
- `applyAiAction`: `add_holdings` lands on the target account only;
  `sync_holdings` adds + patches and deletes nothing.
- Screenshot diff: pure-function tests for match/patch/add/untouched cases
  (mock transport where `coachAsk` path is exercised, as in existing tests).
- Rules intents: merchant/period answers from a fixture brief.
- Full gates per repo rules: `npm run build`, `npm test` vs baseline
  (1 pre-existing `store-extended` localStorage failure).

## Rollout / compatibility

- No vault migration, no env vars, no new dependencies, no server changes.
- `parseAction` signature: extend via options object with defaults so existing
  callers/tests compile unchanged.
- `CoachBrief`/`CoachContext` additions optional → old tests/fixtures pass;
  pack gains sections only when data exists (empty-vault pack unchanged apart
  from section headers for accounts/holdings already present).
- Ship order: read-side enrichment (§1–3, §7) and write-side (§4–6, §8) may
  land as one commit or two (read first, writes second) — builder's plan call;
  either way `CHANGELOG_FIXES.md` entries follow the repo's verified-fix rule.

## Risks

- **Weak-model grounding with more data:** mitigated by caps, labeled lines,
  priority truncation, and keeping aggregates prominent; matched rows are
  small.
- **BYOK privacy:** matched merchant rows leave the device when the user asks
  about them — inherent to the request; aggregates-only sections remain the
  default for everything else. Called out in the pack header comment and here
  for the owner to confirm.
  **DECIDED (owner, 2026-12-15):** scope (a) — matched merchant rows may go
  to whichever provider is configured, platform relay included. The coach
  works fully in the default setup; only rows matched to the user's question
  leave the device. Footer copy ("reads only your encrypted vault") gets a
  small accuracy update in §8. See Appendix.
- **Vision variance:** screenshot extraction quality depends on provider;
  strict-JSON + local diff + confirm card mean a bad extraction shows up as
  wrong *proposals*, never silent writes.
- **Ambiguous patches:** symbol matches on normalization only; anything
  ambiguous → clarifying question (existing contract rule), no guessing.

## Appendix — builder-check resolutions (2026-12-15)

A fresh builder reviewed this spec cold and raised 11 questions. Ten are
settled below (project precedent or builder's call, marked as such); one is
the owner's decision above.

1. **Calibration on sync/add** — applier clears `brokerValueBase` +
   `navFactor` via new `ActionStore.updateAccount` after adds/patches
   (mirrors manual Portfolio UI; §5).
2. **Allocation sleeves** — excluded from screenshot diff, reported
   untouched (§6).
3. **Screenshot field mapping** — tolerant extraction + derivation rules +
   confirm-card visibility (§6). Owner sample screenshots welcome anytime;
   not a blocker.
4. **Sync scope** — single-account v1, most-matched account wins, other rows
   reported skipped (§6).
5. **Sync producer** — local diff only; not in the LLM marker contract;
   extractor-first single vision call with `coachAsk` fallback (§5–6).
6. **Account numbers** — effective `portfolioPnl` values (what the screens
   show), `CoachContext` gains `contributions` (§1).
7. **Token bound vs holdings** — totals never truncated; holding lines
   capped top-25 by value in the pack (§3).
8. **Duplicate-symbol adds** — reuse `create_portfolio` merge (weighted-avg
   entry, idempotent re-apply) (§5).
9. **Old period totals** — exact hinted-month/year aggregate from the
   finder, beyond the 12-month series (§2).
10. **Multi-turn matching** — hints from question + last user turn; ordinal
    follow-ups resolve against the previous question's matches (§2).
11. **Privacy scope for matched rows** — DECIDED by owner (2026-12-15):
    any configured provider, platform relay included (see Risks).

## Open decisions left to the builder (with defaults)

- Exact caps (matched 25, months 12, merchants 8, largest 5) and the char
  budget number derived from the ≤4k-token target.
- Threading the question into brief building vs pack building (§2 note).
- Placement of `diffHoldingsAgainstScreenshot` and sync-intent keywords.
- Whether `parseAction` takes an options object `{categories, accountIds}`
  (preferred) vs positional params.
