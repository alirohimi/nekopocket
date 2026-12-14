# Coach Complete Context + Intent-Based Updates Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the AI Coach the user's complete financial picture (all accounts/holdings with values and P&L, emergency lines, budgets/recurring/debts/goals, all-history spending analytics, and question-matched old transactions with ids), and let it update data confirm-first — including holdings extracted from a portfolio screenshot.

**Architecture:** Approach A from the spec — a richer locally-built brief (effective `portfolioPnl` account numbers, per-holding detail, all-history aggregates, deterministic question-matched transactions) rendered into the existing labeled-lines context pack; writes extend the existing `[ACTION:]` marker + confirmation-card machinery with `add_holdings`, plus a locally-diffed `sync_holdings` batch produced only by the screenshot extractor (never by free-form model text).

**Tech Stack:** React 18 + TypeScript + Vite PWA (client-only, zero new dependencies), Vitest (`environment: node`, happy-dom only where sessionStorage/DOM is needed). No backend, no env changes, no vault migration.

**Spec:** `docs/superpowers/specs/2026-12-15-coach-complete-context-design.md`

## Global Constraints

- No new dependencies, no hosted services, no backend (repo zero-cost rule).
- **Confirm-first writes, always.** No action kind is ever applied without the CoachView confirmation card. Rules tier never proposes actions.
- **No `delete_holding` in v1**; screenshot sync may add and patch, never delete. Allocation sleeves (`isAllocation`) are excluded from the screenshot diff and from `holding_patch` targeting in syncs.
- **Sync is single-account in v1** (most-matched account); `sync_holdings` is produced ONLY by the local diff — it is NOT added to the LLM `ACTION_CONTRACT` marker shapes.
- **Caps (exact values):** matched transactions cap **25**; spending-history monthly series **12** months; pack holdings lines **top 25 by value**; pack char budget **`PACK_CHAR_BUDGET = 16000`** (~4k tokens) with portfolio/account totals never truncated.
- **Privacy (owner-decided 2026-12-15):** question-matched merchant rows may go to whichever provider is configured, platform relay included; only matched rows leave the device beyond today's aggregates/recent-10.
- `parseAction` stays backward-compatible: existing positional `Category[]` callers keep working.
- Code and comments in English; comment style explains *why* with `Task NNN`/context references as in surrounding code.
- Test baseline invariant: exactly **1 pre-existing failure** (`tests/store-extended.test.ts` localStorage in node env). New tests increase the pass count; the failure stays exactly that one. `npm run build` is the typecheck gate.
- Env vars only in `src/services/supabase.ts` and relay resolvers — this plan adds none.

## Review Focus

- **Empty/first-run vault** (no expenses, holdings, or emergency lines): coach must answer honestly ("none tracked yet"), pack sections omit cleanly, no NaN — pinned in Task 3 (pack) and Task 6 (rules intents).
- **Huge vault** (5,000 expenses, 300 holdings): pack stays ≤ `PACK_CHAR_BUDGET`, caps hold, finder ordering deterministic — pinned in Task 3.
- **Ambiguous follow-ups** ("delete that charge", "delete the second one"): matching must resolve via last user turn / previous matched list, and anything unresolvable must degrade to a clarifying question — never a guessed action target — pinned in Task 3 (finder) with the confirm card always showing merchant+amount+date (Task 4).
- **Non-vision provider or garbage extractor JSON**: degraded toast + rules answer; no fabricated sync proposal may reach the confirm card — pinned in Task 5.
- **Broker-calibrated account + duplicate-symbol sync**: calibration (`brokerValueBase`, `navFactor`) cleared exactly once on apply, same-symbol lots merge with weighted-average entry, no double-counting — pinned in Tasks 4–5 applier tests.

## File Structure

- Modify: `src/ai/coach.ts` — `CoachContext`/`CoachBrief` enrichment, `buildBrief` account/holding/emergency/history facts, `findRelevantExpenses` + `periodAggregate`, `buildContextPack` sections + budget, `coachAsk` threading + image-sync precedence, prompt wording, rules intents.
- Modify: `src/ai/actions.ts` — `Action` gains `add_holdings` + `sync_holdings`; `parseAction` options overload; `applyAction` cases; shared lot-merge helper extracted from `applyCreatePortfolio`; `ActionStore.updateAccount`; `ACTION_CONTRACT` shape 6 only.
- Modify: `src/ai/brokerSync.ts` — `parseHoldingsScreenshot` extractor + `ExtractedHoldingRow` + pure `diffHoldingsAgainstScreenshot`.
- Modify: `src/views/CoachView.tsx` — pass `contributions`/budgets/recurring/liabilities/goals into `ctx`; confirm-card rendering for `add_holdings`/`sync_holdings`; disclaimer copy.
- Create: `tests/coach-context.test.ts` — brief/pack/finder/applier/diff/rules tests for this feature (keep `tests/coach.test.ts` untouched except where a signature change forces it).
- Docs: this plan; `CHANGELOG_FIXES.md` entry in Task 7 (only after browser verification passes).

Interfaces locked by this plan (later tasks consume these exact shapes):

```ts
// coach.ts
interface CoachContext { /* existing */ contributions?: Contribution[]; budgets?: Budget[]; recurring?: Recurring[]; liabilities?: Liability[]; goals?: SavingsGoal[]; }
interface CoachBrief {
  // existing fields unchanged, plus:
  accountsDetail?: Array<{ id: string; platformName: string; accountType: string; valueBase: number; costBase: number; capitalBase: number; pnlBase: number | null; returnPct: number | null }>;
  holdingsDetail?: Array<{ id: string; accountId: string; accountName: string; symbol: string; assetClass: string; currency: string; units: number; entryPrice: number; price: number | null; valueBase: number; costBase: number; pnlBase: number; pnlPct: number | null; weightPct: number }>;
  emergencyLines?: Array<{ name: string; kind: 'account' | 'manual'; valueBase: number; liquid: boolean }>;
  spendingHistory?: { months: Array<{ month: string; spendBase: number; incomeBase: number }>; topCategoriesAllTime: Array<{ name: string; totalBase: number; pct: number }>; topMerchants: Array<{ merchant: string; totalBase: number; count: number }>; incomeAllTimeBase: number; incomeLast90Base: number; largest: Array<{ id: string; merchant: string; category: string; amountBase: number; when: string }>; coverage: { count: number; firstWhen: string; lastWhen: string } };
  budgetsBrief?: Array<{ category: string; capBase: number; period: string; spentBase: number }>;
  recurringBrief?: Array<{ name: string; amountBase: number; period: string; nextDue: string }>;
  liabilitiesBrief?: Array<{ name: string; balanceBase: number; minPaymentBase: number; apr: number }>;
  goalsBrief?: Array<{ name: string; targetBase: number; fundedBase: number; deadline: string }>;
  matchedExpenses?: Array<{ id: string; merchant: string; category: string; amountBase: number; when: string }>;
  periodAggregate?: { label: string; totalBase: number; count: number } | null;
}
findRelevantExpenses(expenses: Expense[], question: string, now?: number): Expense[]
periodAggregate(expenses: Expense[], question: string, now?: number): { label: string; totalBase: number; count: number } | null
PACK_CHAR_BUDGET = 16000

// actions.ts
type Action = /* existing */ | { action: 'add_holdings'; accountId: string; holdings: ProposedHolding[] }
  | { action: 'sync_holdings'; accountId: string; adds: ProposedHolding[]; patches: Array<{ targetId: string; patches: HoldingPatch }> }
parseAction(raw: string, catsOrOpts?: Category[] | { categories?: Category[]; accountIds?: string[] }, now?: number): ActionValidation
interface ActionStore { /* existing */ updateAccount: (id: string, patch: Partial<Omit<InvestmentAccount, 'id' | 'baseCurrencyValue' | 'lastUpdated'>>) => void; }

// brokerSync.ts
interface ExtractedHoldingRow { accountName: string; symbol: string; assetClass?: string; units?: number; entryPrice?: number; totalCost?: number; currentPrice?: number; totalValue?: number; currency: string }
parseHoldingsScreenshot(cfg: LLMConfig, imageDataUrl: string, accounts: Array<{ id: string; platformName: string; accountType?: string }>, baseCurrency: string, transport?: (cfg: LLMConfig, sys: string, user: string, images?: string[]) => Promise<string>): Promise<ExtractedHoldingRow[]>
diffHoldingsAgainstScreenshot(holdings: InvestmentHolding[], rows: ExtractedHoldingRow[], accounts: Array<{ id: string; platformName: string; accountType?: string }>): { accountId: string | null; adds: ProposedHolding[]; patches: Array<{ targetId: string; patches: HoldingPatch }>; skipped: string[]; sleevesUntouched: string[] }
wantsScreenshotSync(question: string): boolean   // lives in coach.ts, consumed by coachAsk
```

---

### Task 1: Enriched brief — effective account/holding/emergency facts

**Files:**
- Modify: `src/ai/coach.ts` (`CoachContext`, `CoachBrief`, `buildBrief`)
- Test: `tests/coach-context.test.ts` (create)

**Interfaces:**
- Consumes: `portfolioPnl(summary, accounts, contributions, { now, rateToBase })` from `src/insights/autoinvest.ts`; `PortfolioSummary.byAccount`/`HoldingLine` from `src/ai/portfolio.ts`; `computeEmergency` result `lines: EmergencyLine[]` (`{name, kind, valueBase, liquid}`) from `src/insights/emergency.ts`.
- Produces: `CoachContext.contributions/budgets/recurring/liabilities/goals` (optional), `CoachBrief.accountsDetail/holdingsDetail/emergencyLines/budgetsBrief/recurringBrief/liabilitiesBrief/goalsBrief` as locked above. Later tasks (pack, rules) read only these.

- [ ] **Step 1: Write the failing tests**

In `tests/coach-context.test.ts`, reusing the fixture style of `tests/coach.test.ts` (extend its ctx factory pattern locally in the new file):

```ts
it('accountsDetail uses effective (broker-predicted) values, not raw quote totals', () => {
  const brief = buildBrief(ctxWithBrokerCalibratedAccount());
  const acc = brief.accountsDetail![0];
  // brokerValueBase 10000, live quote total 8000 -> effective value wins
  expect(acc.valueBase).toBe(10000);
  expect(acc.platformName).toBe('Hata');
});

it('holdingsDetail carries entry/current/value/cost/pnl per holding', () => {
  const brief = buildBrief(ctxWithBtcHolding());
  const h = brief.holdingsDetail![0];
  expect(h).toMatchObject({ symbol: 'BTC', accountName: 'Hata', units: 0.5, entryPrice: 300000 });
  expect(h.valueBase).toBeGreaterThan(0);
  expect(h.costBase).toBe(150000);
  expect(h.pnlBase).toBeCloseTo(h.valueBase - h.costBase, 6);
});

it('emergencyLines lists each reserve line with its base value', () => {
  const brief = buildBrief(ctxWithEmergency());
  expect(brief.emergencyLines?.length).toBeGreaterThan(0);
  expect(brief.emergencyLines![0]).toMatchObject({ kind: 'account' });
});

it('empty vault -> detail arrays empty, existing aggregates stay finite (no NaN)', () => {
  const brief = buildBrief(emptyCtx());
  expect(brief.netWorthBase).toBe(0);
  expect(brief.accountsDetail).toEqual([]);
  expect(brief.holdingsDetail).toEqual([]);
});

it('budgets/recurring/liabilities/goals briefs populate from ctx collections when present', () => {
  const brief = buildBrief(ctxWithMoneyModules());
  expect(brief.budgetsBrief![0]).toMatchObject({ category: 'Food', capBase: 1500 });
  expect(brief.budgetsBrief![0].spentBase).toBeGreaterThan(0);
  expect(brief.recurringBrief![0].name).toBe('Rent');
  expect(brief.liabilitiesBrief![0].balanceBase).toBe(4200);
  expect(brief.goalsBrief![0].name).toBe('Emergency trip');
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/coach-context.test.ts`
Expected: FAIL — `accountsDetail` undefined / type errors.

- [ ] **Step 3: Implement**

In `coach.ts`: extend `CoachContext` (optional fields above, JSDoc noting the view passes them when present). In `buildBrief`, after computing today's aggregates:

- Build a `rateToBase` closure from `ctx.fx` (`code === base ? 1 : fxService.toBase(1, code, fx)`, NaN → 0 guard like `valueInBase` consumers).
- `accountsDetail`: if `ctx.portfolio` exists, call `portfolioPnl(ctx.portfolio, accounts, ctx.contributions ?? [], { now, rateToBase: fx ? rateToBase : undefined })` and map its lines (`PnlAccount`: account, valueBase, capitalBase, pnlBase, returnPct, costBase) to the locked shape. If no portfolio summary, derive per-account from `perHolding` sums grouped by `holding.accountId` (value/cost only, `capitalBase` from `initialDepositBase ?? 0`, `pnlBase` null when no deposit).
- `holdingsDetail`: prefer `ctx.portfolio` lines (`HoldingLine.valueBase/costBase` — these are the scaled display values) joined with holding fields + quote price (`quote?.price ?? currentPriceBase`); `pnlPct = costBase > 0 ? (valueBase-costBase)/costBase*100 : null`; `weightPct` vs `totalValueBase`. Without a summary, compute value/cost from quotes+entry as `buildBrief` does today.
- `emergencyLines`: from the existing `computeEmergency` result's `lines` (already computed for `emergencyBrief`): map `{name, kind, valueBase: round2, liquid}`. Absent emergency ctx → `undefined`.
- `netWorthBase`: when `portfolioPnl` ran, use its total value; otherwise keep today's `portfolio?.totalValueBase ?? totalVal` (existing tests in `coach.test.ts` must still pass — adjust only if a fixture explicitly sets contributions/broker values).
- `budgetsBrief`: from `ctx.budgets` — `{ category, capBase: round2(cap), period, spentBase }` where `spentBase` sums this-category non-Income `baseAmount` in the current period. Reuse an existing period-spent helper from `src/insights/budgets.ts` if one fits its exports; otherwise calendar-month sum for `monthly`, rolling 30d for other periods (document the choice in a comment). `recurringBrief`: active items only → `{ name, amountBase: round2, period, nextDue: ISO date }`. `liabilitiesBrief`: `{ name, balanceBase: round2(balance), minPaymentBase: round2(minPayment), apr }`. `goalsBrief`: `{ name, targetBase: round2(target), fundedBase: round2(funded), deadline: ISO or '' }`. Absent collections → `undefined` (pack omits sections).

Types for `Contribution/Budget/Recurring/Liability/SavingsGoal` come from `../domain/types` (already imported there for other types).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/coach-context.test.ts tests/coach.test.ts`
Expected: PASS (new tests + all pre-existing coach tests unchanged).

- [ ] **Step 5: Commit**

```bash
git add src/ai/coach.ts tests/coach-context.test.ts
git commit -m "feat(coach): brief carries effective account/holding/emergency detail"
```

---

### Task 2: Spending-history analytics over the full ledger

**Files:**
- Modify: `src/ai/coach.ts` (`CoachBrief.spendingHistory`, `buildBrief`)
- Test: `tests/coach-context.test.ts`

**Interfaces:**
- Consumes: `Expense[]` from `ctx.expenses` (fields: `id, merchant, category, baseAmount, timestamp, note`).
- Produces: `CoachBrief.spendingHistory` with the locked shape above. Pack (Task 3) and rules intents (Task 6) read only this.

- [ ] **Step 1: Write the failing tests**

```ts
it('spendingHistory aggregates ALL history: months, merchants, income, largest, coverage', () => {
  const brief = buildBrief(ctxWithMultiYearExpenses());
  const sh = brief.spendingHistory!;
  expect(sh.coverage.count).toBe(24);
  expect(sh.coverage.firstWhen).toBe('2024-03-05');
  expect(sh.months).toHaveLength(12);
  expect(sh.months[11].month).toBe('2026-12'); // fixture `now` = Dec 2026
  expect(sh.incomeAllTimeBase).toBeGreaterThan(0);
  expect(sh.topMerchants[0].merchant).toBe('GrabFood');
  expect(sh.largest[0].amountBase).toBe(Math.max(...fixtureAmounts));
  // income never counts as spend:
  expect(sh.months.reduce((s, m) => s + m.spendBase, 0)).toBeLessThan(sh.incomeAllTimeBase * 10);
});

it('spendingHistory is absent-safe on an empty ledger', () => {
  const sh = buildBrief(emptyCtx()).spendingHistory!;
  expect(sh.coverage.count).toBe(0);
  expect(sh.months).toEqual([]);
  expect(sh.topMerchants).toEqual([]);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/coach-context.test.ts`
Expected: FAIL — `spendingHistory` undefined.

- [ ] **Step 3: Implement**

In `buildBrief`, one pass over `expenses` (already iterated for category totals — fold in, no second full pass beyond O(n) sorts):

- Bucket by UTC month key `YYYY-MM` from `timestamp` (skip rows with non-finite timestamp for series but still count in coverage when timestamp valid — fixture rows all valid; guard anyway). Spend excludes `category === 'Income'`; income bucket only Income rows. Keep last 12 buckets by month key relative to `now` (include zero months? No — only months with data, sorted ascending; label relies on keys).
- `topMerchants`: group non-Income by `merchant` (fallback `'unknown'`), sum `baseAmount`, count; sort desc by total; cap 8. Skip empty-merchant rows from the merchant list (they still count in months/coverage).
- `largest`: top 5 non-Income rows by `baseAmount` desc, mapped to `{id, merchant, category, amountBase: round2, when: ISO date}`.
- `incomeAllTimeBase`: sum Income `baseAmount`; `incomeLast90Base`: Income rows with `timestamp >= now - 90d`.
- `coverage`: count of all rows with finite timestamp; first/last ISO dates (empty strings when none).

All amounts via existing `round(v, 2)`. NaN amounts contribute 0 (guard `Number.isFinite(e.baseAmount)`).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/coach-context.test.ts tests/coach.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/ai/coach.ts tests/coach-context.test.ts
git commit -m "feat(coach): all-history spending analytics in brief"
```

---

### Task 3: Question-matched transactions, period aggregate, enriched pack with budget

**Files:**
- Modify: `src/ai/coach.ts` (`findRelevantExpenses`, `periodAggregate`, `buildContextPack`, `coachAsk`, `PACK_CHAR_BUDGET`)
- Test: `tests/coach-context.test.ts`

**Interfaces:**
- Consumes: `CoachBrief` from Tasks 1–2; `Expense` fields (`merchant, category, originalAmount, baseAmount, timestamp, note`).
- Produces: `findRelevantExpenses`, `periodAggregate`, `PACK_CHAR_BUDGET`, pack sections `## ACCOUNTS`, `## HOLDINGS`, `## EMERGENCY LINES`, `## SPENDING HISTORY`, `## MATCHED TRANSACTIONS`, `## BUDGETS`, `## RECURRING`, `## DEBTS`, `## GOALS` (only when data present); `CoachBrief.matchedExpenses/periodAggregate` set by `coachAsk` on a copy of the brief (buildBrief signature unchanged).

- [ ] **Step 1: Write the failing tests**

```ts
it('finder: merchant hint retrieves the old GrabFood row with its id', () => {
  const rows = findRelevantExpenses(fixtureExpenses(), 'how much did I spend at GrabFood in March?');
  expect(rows[0].id).toBe('exp-grabfood-mar');
});

it('finder: follow-up uses the last user turn ("delete that GrabFood charge")', () => {
  const q = 'delete that GrabFood charge';
  const rows = findRelevantExpenses(fixtureExpenses(), q);
  expect(rows.map(r => r.id)).toContain('exp-grabfood-mar');
});

it('finder: no hints -> empty; cap 25 respected on a 500-row hit set', () => {
  expect(findRelevantExpenses(fixtureExpenses(), 'thanks')).toEqual([]);
  expect(findRelevantExpenses(bigFixture(), 'coffee').length).toBe(25);
});

it('periodAggregate sums the exact hinted month beyond the 12-month series', () => {
  const agg = periodAggregate(fixtureExpenses(), 'what did I spend in March 2024?', FIXTURE_NOW);
  expect(agg).toMatchObject({ label: 'March 2024', count: 3 });
  expect(agg!.totalBase).toBe(120); // fixture sum
});

it('pack: sections present, holdings capped top-25 by value with remainder note', () => {
  const pack = buildContextPack(briefWith(300, 'holdings'));
  expect(pack).toContain('## ACCOUNTS');
  expect(pack).toContain('more not shown');
});

it('pack: 5,000-expense fixture stays within PACK_CHAR_BUDGET and keeps account totals', () => {
  const pack = buildContextPack(briefWith(5000, 'expenses'));
  expect(pack.length).toBeLessThanOrEqual(PACK_CHAR_BUDGET);
  expect(pack).toContain('## PORTFOLIO');
});

it('pack: empty brief still emits the original section order (existing order test intact)', () => {
  const pack = buildContextPack(buildBrief(emptyCtx()));
  expect(pack.indexOf('## PORTFOLIO')).toBeLessThan(pack.indexOf('## SPENDING'));
});
```

(Existing `buildContextPack` order test in `tests/coach.test.ts` asserts the required order — new sections must slot in without breaking the asserted relative order of the originals.)

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/coach-context.test.ts`
Expected: FAIL — functions missing / sections absent.

- [ ] **Step 3: Implement finder + aggregate**

`findRelevantExpenses(expenses, question, now = Date.now())`:

- Merchants: tokenize question into ≥3-char lowercase words; a row scores +3 per merchant token contained in the question (merchant lowercased, word-boundary-ish substring match is acceptable and deterministic).
- Categories: exact category names from the rows present in the question (case-insensitive) score +2.
- Amounts: numbers parsed from the question (strip commas/currency symbols); row scores +2 when `|baseAmount − n| / max(n,1) ≤ 0.01` or same for `originalAmount`.
- Dates: month names (Jan…Dec, full + 3-letter) optionally with a 4-digit year; bare year; relative phrases `last month`, `this month`, `last year`. Matching row month (UTC) scores +2; month+year both +3 total.
- Keep score > 0, sort by score desc then `timestamp` desc, cap 25.
- Ordinal follow-ups: handled in `coachAsk` (below), not here.

`periodAggregate(expenses, question, now)`: parse the same date hints; when a specific month (±year) or bare year is found, sum non-Income `baseAmount` over matching rows, return `{ label, totalBase: round2, count }` (`label` like `March 2024` or `2024`); relative phrases (`last month`) resolve against `now`. No date hint → `null`.

- [ ] **Step 4: Implement pack sections + budget + `coachAsk` threading**

`buildContextPack`: after `## PORTFOLIO` keep today's lines, then insert in this order: `## ACCOUNTS` (accountsDetail lines: `- name — value — deposits X — P&L Y (Z%)`, omit segments when null), `## HOLDINGS` (top 25 by `valueBase` desc: `- id — SYMBOL — accountName — units @entry → price — value — P&L (pct)`, then `- +N more holdings not shown (ids not actionable here)` when capped), `## EMERGENCY LINES` (only when `emergencyLines?.length`: `- name (kind) — value`), keep `## SPENDING` (last-30d, unchanged), then `## SPENDING HISTORY` (coverage line `Transactions: N, first – last`; `Income (all time): … · last 90d: …`; one line per month `2026-12: spend X · income Y`; `Top merchants: A X (n) | B …`; `Largest: id — merchant — amount — date` lines), then `## MATCHED TRANSACTIONS` (period aggregate line `Period March 2024: total X across N transactions` when present, then matched rows in today's RECENT line format), existing `## RECENT`, then `## BUDGETS`/`## RECURRING`/`## DEBTS`/`## GOALS` only when the corresponding brief arrays are non-empty, then CATEGORIES and HISTORY as today.

Budget enforcement: assemble section strings in priority order (PORTFOLIO, ACCOUNTS, HOLDINGS totals line, SAFETY CUSHION, SPENDING, SPENDING HISTORY summary lines, MATCHED, RECENT, CATEGORIES, HISTORY, optional sections); while total length > `PACK_CHAR_BUDGET`, drop trailing lines from the lowest-priority list present (MATCHED tail → SPENDING HISTORY month lines → merchant tail → HISTORY tail). Totals lines themselves are never dropped. Keep the function deterministic: same brief+history → identical string (existing test).

`coachAsk`: after `const brief = buildBrief(ctx)`, compute

```ts
const hintText = [lastUserTurnText(history), question].filter(Boolean).join('\n');
let matched = findRelevantExpenses(ctx.expenses, hintText, ctx.now);
// ordinal follow-up: "delete the second one" with no merchant hint -> reuse
// the finder result for the previous user question if this one matched none.
if (matched.length === 0 && /\b(first|second|third|fourth|fifth|last)\b.*\b(one|row|charge|transaction)\b/i.test(question)) {
  const prevQ = lastUserTurnText(history);
  if (prevQ) matched = findRelevantExpenses(ctx.expenses, prevQ, ctx.now);
}
const brief2 = { ...brief, matchedExpenses: matched.map(...same shape as recentExpenses), periodAggregate: periodAggregate(ctx.expenses, hintText, ctx.now) };
```

and use `brief2` for prompt + fallback below. (Ordinal indexing itself — picking "the second one" — is left to the model reading the ordered matched list plus the confirm card showing merchant/amount/date; the finder only guarantees the right candidate set is present.)

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx vitest run tests/coach-context.test.ts tests/coach.test.ts`
Expected: PASS (including the pre-existing deterministic-pack and section-order tests).

- [ ] **Step 6: Commit**

```bash
git add src/ai/coach.ts tests/coach-context.test.ts
git commit -m "feat(coach): question-matched transactions + enriched context pack with budget"
```

---

### Task 4: `add_holdings` action — parse, apply (merge + calibration clear), confirm card

**Files:**
- Modify: `src/ai/actions.ts` (`Action`, `parseAction`, `applyAction`, `applyCreatePortfolio` merge extraction, `ActionStore`, `ACTION_CONTRACT`)
- Modify: `src/views/CoachView.tsx` (confirm card for `add_holdings`; wire `updateAccount` into the action-store object in `applyAction`)
- Test: `tests/coach-context.test.ts` (+ existing `tests/actions*.test.ts` patterns if present — check with `ls tests | grep action`)

**Interfaces:**
- Consumes: `ProposedHolding` shape (existing), `store.addHolding/updateHolding/updateAccount` (existing store surface; `updateAccount` patch semantics already delete `brokerValueBase` when passed `undefined` — see `store.tsx` `updateAccount`).
- Produces: `Action` variant `{ action: 'add_holdings'; accountId: string; holdings: ProposedHolding[] }`; `ACTION_CONTRACT` shape 6; confirm-card rendering.

- [ ] **Step 1: Write the failing tests**

```ts
it('parseAction: add_holdings accepted with a known accountId', () => {
  const raw = '[ACTION:{"action":"add_holdings","accountId":"acc-1","holdings":[{"symbol":"BTC","assetClass":"crypto","currency":"MYR","units":0.5,"entryPrice":300000}]}]';
  const r = parseAction(raw, { categories: [], accountIds: ['acc-1'] });
  expect(r.ok).toBe(true);
  expect(r.action).toMatchObject({ action: 'add_holdings', accountId: 'acc-1' });
});

it('parseAction: add_holdings with unknown accountId is rejected with a reason', () => {
  const raw = '[ACTION:{"action":"add_holdings","accountId":"nope","holdings":[{"symbol":"BTC","assetClass":"crypto","currency":"MYR","units":1,"entryPrice":1}]}]';
  const r = parseAction(raw, { categories: [], accountIds: ['acc-1'] });
  expect(r.ok).toBe(false);
  expect(r.reason).toMatch(/account/i);
});

it('applyAction add_holdings merges a duplicate symbol lot (weighted-average entry)', async () => {
  // fake ActionStore pre-seeded with BTC 0.5 @ 300000 in acc-1
  const summary = applyAction(fakeStore, { action: 'add_holdings', accountId: 'acc-1', holdings: [{ symbol: 'BTC', assetClass: 'crypto', currency: 'MYR', units: 0.5, entryPrice: 200000 }] });
  expect(summary).toMatch(/merged/i);
  expect(fakeStore.holdings[0]).toMatchObject({ units: 1, averageEntryPrice: 250000 });
});

it('applyAction add_holdings clears stale broker calibration on the target account', () => {
  applyAction(fakeStore, addHoldingsAction);
  expect(fakeStore.updateAccountCalls).toContainEqual(['acc-1', expect.objectContaining({ brokerValueBase: undefined, navFactor: undefined })]);
});

it('legacy positional parseAction(raw, categories) still validates add_expense (back-compat)', () => {
  const r = parseAction('[ACTION:{"action":"add_expense",...}]', fixtureCategories);
  expect(r.ok).toBe(true);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/coach-context.test.ts`
Expected: FAIL — action kind unknown / rejected.

- [ ] **Step 3: Implement parser + applier**

`actions.ts`:

- `parseAction(raw, catsOrOpts?, now?)`: normalize — if `catsOrOpts` is an array, treat as `{ categories: catsOrOpts }`; if object, use fields (defaults `[]`). `coachAsk` call site updated to pass `{ categories: ctx.categories, accountIds: ctx.accounts.map(a => a.id) }`.
- New case `add_holdings`: require non-empty `accountId` present in `accountIds` (when the list is provided; empty list → reject with reason), `holdings` non-empty array; each row validated exactly like `create_portfolio` rows (reuse the existing row validator from the create path — factor it out if inline today).
- `applyAction` case `add_holdings`: extract the lot-merge loop from `applyCreatePortfolio` (existing merge-by account+symbol+currency with weighted-average entry and identical-reapply no-op, ~lines 589–637) into an internal helper `mergeLots(store, accountId, holdings)` used by both paths (`applyCreatePortfolio` behavior unchanged — its existing tests are the regression net). After adds/merges, call `store.updateAccount(accountId, { brokerValueBase: undefined, navFactor: undefined })` once. Summary string includes merged counts like the create path.
- `ActionStore` gains `updateAccount` (same signature as store's). `ACTION_CONTRACT` gains shape 6:

```
6. ADD HOLDINGS TO AN EXISTING ACCOUNT — [ACTION:{"action":"add_holdings","accountId":"<the account id from the data snapshot>","holdings":[{"symbol":"<ticker>","assetClass":"<one of: equity-us|equity-local|etf|crypto|gold|cash|mmf>","currency":"<ISO>","units":<number>,"entryPrice":<number>}]}]
```

and the rules line gains: "accountId must be an id listed under ACCOUNTS in the snapshot."

`CoachView.tsx`: in the `actionStore` object inside `applyAction`, add `updateAccount: store.updateAccount`. Confirm-card branch for `add_holdings` mirroring the `create_portfolio` holdings list: account name (look up from `live`/vault accounts by id) + one line per holding `SYMBOL — units @ entryPrice currency`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/coach-context.test.ts tests/coach.test.ts` plus any `tests/*actions*` file.
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/ai/actions.ts src/views/CoachView.tsx tests/coach-context.test.ts
git commit -m "feat(coach): add_holdings action with lot merge and calibration clear"
```

---

### Task 5: Screenshot holdings extraction + local diff + `sync_holdings`

**Files:**
- Modify: `src/ai/brokerSync.ts` (`ExtractedHoldingRow`, `parseHoldingsScreenshot`, `diffHoldingsAgainstScreenshot`)
- Modify: `src/ai/actions.ts` (`sync_holdings` variant + `applyAction` case; NOT in `ACTION_CONTRACT`)
- Modify: `src/ai/coach.ts` (`wantsScreenshotSync`, `coachAsk` image-sync precedence)
- Modify: `src/views/CoachView.tsx` (confirm card for `sync_holdings`)
- Test: `tests/coach-context.test.ts`

**Interfaces:**
- Consumes: `matchBrokerAccount` + fence stripping pattern from `brokerSync.ts`; `baseCoin` from `services/marketData.ts`; `ProposedHolding`/`HoldingPatch` from `actions.ts`.
- Produces: `sync_holdings` action `{ action: 'sync_holdings'; accountId: string; adds: ProposedHolding[]; patches: Array<{ targetId: string; patches: HoldingPatch }> }` returned as `CoachAnswer.proposedAction`; summary text listing adds/patches/skipped/sleeves.

- [ ] **Step 1: Write the failing tests**

```ts
it('diff: matched row -> patch, new row -> add, sleeve -> untouched, absent holding -> untouched', () => {
  const diff = diffHoldingsAgainstScreenshot(
    [btcHolding(), sleeveHolding(), ethHolding()],
    [row({ symbol: 'BTCMYR', units: 0.6, entryPrice: 310000 }), row({ symbol: 'SOL', units: 10, entryPrice: 700 })],
    [hataAccount()],
  );
  expect(diff.accountId).toBe('acc-hata');
  expect(diff.patches).toEqual([{ targetId: 'h-btc', patches: { units: 0.6, entryPrice: 310000 } }]);
  expect(diff.adds.map(a => a.symbol)).toEqual(['SOL']);
  expect(diff.sleevesUntouched).toContain('CSPX');
  // ETH absent from screenshot -> neither deleted nor mentioned as touched
  expect(JSON.stringify(diff)).not.toContain('h-eth');
});

it('diff: entryPrice derived from totalCost/units; currentPrice preserved on adds', () => {
  const diff = diffHoldingsAgainstScreenshot([], [row({ symbol: 'ETH', units: 2, totalCost: 20000, currentPrice: 12000 })], [hataAccount()]);
  expect(diff.adds[0]).toMatchObject({ symbol: 'ETH', entryPrice: 10000, currentPrice: 12000 });
});

it('parseHoldingsScreenshot: garbage JSON -> [], transport receives the image', async () => {
  const transport = vi.fn(async () => 'not json');
  const rows = await parseHoldingsScreenshot(cfg, 'data:image/png;base64,x', [], 'MYR', transport);
  expect(rows).toEqual([]);
  expect(transport).toHaveBeenCalledOnce();
});

it('coachAsk: sync intent + image uses ONE vision call (extractor) and proposes sync_holdings', async () => {
  const transport = vi.fn(async () => JSON.stringify({ holdings: [ { accountName: 'Hata', symbol: 'BTC', units: 0.6, entryPrice: 310000, currency: 'MYR' } ] }));
  const ans = await coachAsk('sync my Hata portfolio from this screenshot', ctxWithHata(), cfg, [], ['data:image/png;base64,x'], false, transport);
  expect(ans.proposedAction).toMatchObject({ action: 'sync_holdings', accountId: 'acc-hata' });
  expect(transport).toHaveBeenCalledTimes(1);
});

it('applyAction sync_holdings: adds+patch land, calibration cleared, nothing deleted', () => {
  const summary = applyAction(fakeStore, syncActionFixture);
  expect(fakeStore.holdings.map(h => h.symbol).sort()).toEqual(['BTC', 'SOL']);
  expect(summary).toMatch(/synced/i);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/coach-context.test.ts`
Expected: FAIL — functions/action kind missing.

- [ ] **Step 3: Implement extractor + diff in `brokerSync.ts`**

`parseHoldingsScreenshot`: system prompt modeled on `parseBrokerScreenshot` (strict JSON only, shape `{"holdings":[{accountName, symbol, assetClass?, units?, entryPrice?, totalCost?, currentPrice?, totalValue?, currency}]}`), rules: preserve numbers as numbers, never invent rows, currency = displayed or account currency. Call `transport(cfg, sys, prompt, [image])` (default wraps `callLLM(cfg, sys, prompt, images, true, 900)`). Parse fence-stripped JSON; validate rows (symbol non-empty string; numeric fields coerced via `Number(...)`, non-finite → drop field; row dropped only when symbol missing). Return `ExtractedHoldingRow[]` (currency defaults to `baseCurrency`).

`diffHoldingsAgainstScreenshot(holdings, rows, accounts)`:

- Group rows by `matchBrokerAccount(row.accountName, accounts)` (existing scorer, threshold as today). Target account = group with most rows (tie → first by score sum); no matched group → `{ accountId: null, adds: [], patches: [], skipped: [all row symbols], sleevesUntouched: [] }`.
- For target-account rows: normalize symbol via `baseCoin`; find holding with `accountId === target && baseCoin(holding.symbol) === baseCoin(row.symbol)`.
  - Holding is allocation sleeve → add symbol to `sleevesUntouched`, no patch.
  - Matched holding → patch proposal when `units` differs >0.1% relative or derived `entryPrice` differs >0.1% (only fields present in the row; `totalCost` derives entry only when `entryPrice` absent).
  - Unmatched row with resolvable `units` + derived/explicit `entryPrice` → add (assetClass: row's if valid enum, else by account type: crypto wallet→`crypto`, robo→`etf`, else `equity-us`; `currentPrice` carried through for the applier). Unresolvable rows → `skipped`.
- Rows matched to other accounts → `skipped` entries naming the account.

- [ ] **Step 4: Implement `sync_holdings` applier + `coachAsk` precedence**

`actions.ts`: add the variant to `Action` and an `applyAction` case: adds via the Task 4 merge helper (same-symbol merge applies), patches via `store.updateHolding(targetId, mappedPatch)` reusing the `holding_patch` mapping (`entryPrice → averageEntryPrice`, `currency → holdingCurrency`), then one `updateAccount(accountId, { brokerValueBase: undefined, navFactor: undefined })`. Summary: `Synced N holding(s) to <account>: added X, adjusted Y.` — actual account name resolved by applier from `getAccounts()`.

`coach.ts`: export `wantsScreenshotSync(question)` — true when `/sync|update|match|import|screenshot/i` matches (plus attached-image-empty-text handled by caller). In `coachAsk`, before the normal LLM call:

```ts
if (llm && images.length > 0 && (wantsScreenshotSync(question) || question.trim() === '')) {
  try {
    const rows = await parseHoldingsScreenshot(llm, images[0], ctx.accounts, ctx.prefs.baseCurrency, transportAdapter);
    const diff = diffHoldingsAgainstScreenshot(ctx.holdings, rows, ctx.accounts);
    if (diff.accountId && (diff.adds.length || diff.patches.length)) {
      return { text: syncSummary(diff, ctx), source: 'llm', degraded: false,
               proposedAction: { action: 'sync_holdings', accountId: diff.accountId, adds: diff.adds, patches: diff.patches } };
    }
  } catch { /* fall through to the normal path below */ }
}
```

`transportAdapter`: when `coachAsk`'s `transport` parameter is the injected test transport, pass it straight through (same `(cfg, sys, user, images?)` signature — the single-call test above depends on it); on the default path the extractor's own default (`callLLM(cfg, sys, user, images, true, 900)`) applies, so pass `undefined`. `syncSummary` is a small local formatter: counts + skipped account names + sleeves untouched.

`CoachView.tsx`: confirm-card branch for `sync_holdings`: account name, adds list (same line format as `add_holdings`), patch lines `SYMBOL — units old → new · entry old → new` (old values read from `store.vault.holdings` by targetId at render).

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx vitest run tests/coach-context.test.ts tests/coach.test.ts` plus `tests/*broker*` if present.
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/ai/brokerSync.ts src/ai/actions.ts src/ai/coach.ts src/views/CoachView.tsx tests/coach-context.test.ts
git commit -m "feat(coach): screenshot holdings sync via local diff + sync_holdings confirm"
```

---

### Task 6: Rules-tier history intents, prompt wording, footer copy

**Files:**
- Modify: `src/ai/coach.ts` (`coachSystemPrompt` grounding lines, `INTENTS`)
- Modify: `src/views/CoachView.tsx` (`.gem-disclaimer` copy)
- Test: `tests/coach-context.test.ts`

**Interfaces:**
- Consumes: `CoachBrief.spendingHistory`, `periodAggregate`, `matchedExpenses` (Tasks 2–3).
- Produces: rules answers for merchant/period/largest/income questions; updated footer text.

- [ ] **Step 1: Write the failing tests**

```ts
it('rules: merchant history question answers from spendingHistory aggregates', () => {
  const fb = coachFallback('how much have I spent at GrabFood altogether?', briefWithHistory());
  expect(fb.text).toContain('GrabFood');
  expect(fb.source).toBe('rules');
});

it('rules: period question beyond 12 months uses the injected periodAggregate', () => {
  const fb = coachFallback('what did I spend in March 2024?', briefWithPeriodAggregate());
  expect(fb.text).toContain('March 2024');
});

it('rules: largest-expense question names the largest row', () => {
  const fb = coachFallback('what was my largest expense?', briefWithHistory());
  expect(fb.text).toContain('largest');
});

it('system prompt no longer claims aggregates-only; matched-section grounding stated', () => {
  const sys = coachSystemPrompt(briefWithHistory());
  expect(sys).not.toContain('derived aggregates only');
  expect(sys).toContain('MATCHED TRANSACTIONS');
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/coach-context.test.ts`
Expected: FAIL — intents/prompt unchanged.

- [ ] **Step 3: Implement**

`coach.ts` prompt: replace the line `The data snapshot below is derived aggregates only — NOT the raw ledger...` with grounding rules: history questions answer from `## SPENDING HISTORY`; specific old transactions only from `## MATCHED TRANSACTIONS` / `## RECENT` rows (cite merchant/amount/date from those rows, never invent ids); account/holding specifics from `## ACCOUNTS`/`## HOLDINGS`.

`INTENTS`: add three intent objects (regex style consistent with existing ones):

- merchant: `/spent? (at|on|with)|how much .* (at|on) .+|total .* (at|on) /i` + merchant-token match against `spendingHistory.topMerchants` → answer with that merchant's total+count, or fall back to matched-count phrasing when absent ("no tracked spend at X").
- period: month-name/year regex — answer from `brief.periodAggregate` when present, else from `spendingHistory.months` entry for that month, else honest "no tracked spend in <period>".
- largest: `/largest|biggest/` → `spendingHistory.largest[0]` facts.

Order matters: place these before the generic `spend` intent so specific questions win (existing intent list is longest-context-wins per its comment — verify ordering rule in `coachFallback` and place accordingly).

`CoachView.tsx` disclaimer (exact new copy):

```
OmniFlow Coach reads only your encrypted vault. Transactions matched to your question are sent to the AI provider you configured. Verify key figures before acting.
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/coach-context.test.ts tests/coach.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/ai/coach.ts src/views/CoachView.tsx tests/coach-context.test.ts
git commit -m "feat(coach): rules-tier history answers + honest matched-rows copy"
```

---

### Task 7: End-to-end verification + changelog

**Files:**
- Modify: `CHANGELOG_FIXES.md` (new top entry, next Fix number at execution time)
- No code files expected; fix forward if verification finds a defect (new failing test first).

**Interfaces:**
- Consumes: Tasks 1–6 as shipped. Produces: verified-live evidence + changelog entry (Deploy cell starts `PENDING verifikasi`→ flipped only with deploy proof per repo rule; if the owner deploys separately, record actual state).

- [ ] **Step 1: Full gates**

Run: `npm run build` → PASS. Run: `npm test` → exactly 1 failed (pre-existing `store-extended` localStorage), all new tests passing; quote before/after counts in the changelog entry.

- [ ] **Step 2: Browser verification (local shadow/dev server, mobile + desktop)**

With a vault containing an old (months-back) transaction and a HATA-style holding:

1. Coach: ask "what did I spend at <old merchant> in <old month>?" → answer cites the old row/total (not "no data").
2. Coach: "delete that <old merchant> charge" → confirm card shows that exact row (merchant/amount/date); Dismiss leaves vault unchanged (re-ask to confirm still present).
3. Attach a portfolio screenshot (or a synthetic holdings image if no real screenshot is handy) with sync wording → confirm card lists adds/patches/skipped; Apply → Portfolio shows updated units/entry; P&L recalculates.
4. Switch base currency and re-ask a history question → numbers still grounded (FX degraded paths covered by tests; online path by this smoke).

Screenshot evidence saved under `/tmp/` per session workflow; describe results in the commit/PR summary, not code comments.

- [ ] **Step 3: Changelog entry**

Add the entry at the TOP of `CHANGELOG_FIXES.md` in the established table format: Tanggal (execution date) · File (the five files above) · Masalah · Akar (brief was aggregates+recent-10 only; no add-to-existing-account or screenshot-diff write path) · Fix (summary of Tasks 1–6) · Verifikasi (real numbers: build result, test counts before/after, browser smoke outcomes) · Pelajaran · Log Keyword (`buildBrief`, `findRelevantExpenses`, `add_holdings`, `sync_holdings`, `parseHoldingsScreenshot`) · Deploy (honest state at write time).

- [ ] **Step 4: Commit**

```bash
git add CHANGELOG_FIXES.md
git commit -m "docs: changelog for coach complete-context + updates"
```

---

## Self-review notes (for the executor)

- Spec §1–§8 map: portfolio detail → Task 1; history analytics → Task 2; finder/pack/budget → Task 3; existing-action grounding → Tasks 3–4 (pack ids); `add_holdings` → Task 4; `sync_holdings` + extractor → Task 5; rules tier → Task 6; view glue/footer → Tasks 4–6; testing per task; rollout compat via optional fields + `parseAction` overload (Tasks 1, 4). No spec section is unowned.
- Appendix decisions from the builder check are encoded where they bite: calibration clear (T4/T5), sleeves excluded (T5), single-account sync (T5), local-diff-only sync (T5), effective account numbers (T1), holdings cap (T3), lot merge (T4), period aggregate (T3), multi-turn matching (T3). Privacy decision (any configured provider) is Task 3's threading + Task 6's footer copy.
- Type consistency: `ProposedHolding` (existing `actions.ts`), `HoldingPatch` (existing), `SyncDiff` shape returned by `diffHoldingsAgainstScreenshot` is consumed by `coachAsk` summary + the `sync_holdings` action in Task 5 — keep field names identical across those two steps.
