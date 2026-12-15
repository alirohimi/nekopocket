# Card Layout Polish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the uneven card look and the empty More page from the owner's screenshots — consistent card-stack spacing, one card-header pattern, balanced KPI cards, separated Activity cards with a capped-width form, a compact Portfolio controls bar, and a grouped More menu — without changing any behavior or data flow.

**Architecture:** CSS-first. `src/theme.css` gains the shared patterns (`.page-stack`, `.stack-col`, `.card-head`, `.tsel-nav`, `.more-*`) and each view adopts them in place; section order, render gates, and Codex's navigation structure are untouched. Proof is source-reading layout tests in this repo's existing convention (`tests/expenses-layout.test.ts` style: read the .tsx/.css source and assert pinned strings), so every task starts from a failing assertion.

**Tech Stack:** React 18 + TypeScript + Vite PWA, plain CSS in `src/theme.css` (no new dependencies), Vitest (`npm test`).

**Spec:** `docs/superpowers/specs/2026-12-15-card-layout-polish-design.md`

## Global Constraints

- No behavior, data, calculation, or store changes; empty-vault states render exactly as today.
- No new dependencies, fonts, colors, or backend. New CSS uses existing var() tokens only (no literal hex).
- Keep every string the existing tests pin, notably: `.section-title` margins (`28px 2px 12px`; `margin-top: 24px` under 480px), `.hist-sort { margin-top: 8px; }`, the History count-row JSX in `ExpensesView.tsx` (`<div className="row muted small" style={{ marginBottom: 8, …`), render order SpendingBreakdown → sort row → History heading, `const overview = section === 'overview' && hasAccounts;` (`InvestmentsView.tsx:1338`), `aria-label="Portfolio tools"`, and `<ErrorBoundary context="Savings goals">` in `App.tsx`.
- Verification gate after every task: `npm run build` must pass; `npm test` must match the known baseline of exactly one failing file — `tests/store-extended.test.ts` ("persists a per-user device handle…", pre-existing `localStorage` under node env). Do not fix that failure; do not add another.
- The UI must survive a fresh empty vault and a 360px phone viewport (no horizontal overflow; coarse-pointer targets ≥44px).

## Review Focus

- **Empty/first-data states bite first:** a fresh vault must show the existing Home start card (no KPI row), and the new "Spent this month" sub-line must never print a meaningless `MYR 0/day` — when there is no recent spending it reads "No spending in the last 30 days" (Task 2 test).
- **Phone width (360px):** the merged Portfolio controls bar must wrap whole control groups (no half-cut segmented control, no page-level horizontal scroll), and More blurbs must ellipsize/wrap inside their row instead of pushing the chevron off-screen (Tasks 4–5 tests assert the wrap/grid rules).
- **Touch targets:** the nav-size select trigger is 36px on fine pointers but must reach 44px under `pointer: coarse`, matching `.seg button` (Task 4 test pins the coarse rule).
- **Pinned layout contracts:** restyling wrappers must not disturb the exact strings listed in Global Constraints — the full suite (not just the new test file) runs at every task gate (Tasks 3–5).
- **Light theme:** new accent surfaces (More icon tiles, featured Coach border) use `var(--accent-soft)` / `color-mix` with tokens, never literal colors, so `html[data-theme='light']` stays correct (Task 5 test asserts token usage; Task 6 spot-checks light mode).

---

Before Task 1: commit the spec and this plan together:
`git add docs/superpowers/specs/2026-12-15-card-layout-polish-design.md docs/superpowers/plans/2026-12-15-card-layout-polish.md && git commit -m "docs: card layout polish design + plan"`

All line numbers below are as of HEAD `c893443`; search by the quoted class/string if they drift.

### Task 1: Shared card patterns in theme.css

**Files:**
- Create: `tests/card-layout-polish.test.ts`
- Modify: `src/theme.css` (insert after the `.card` rules, ~line 1251, so `.card-head h2` wins over `.card h2` at equal specificity)

**Interfaces:**
- Consumes: nothing.
- Produces: CSS classes `.page-stack` (flex column, gap 20px), `.stack-col` (flex column, gap 20px, min-width 0), `.card-head` (flex space-between wrap, margin-bottom 12px), `.card-head h2 { margin: 0 }`. Tasks 2–3 consume these exact names.

- [ ] **Step 1: Write the failing test**

Create `tests/card-layout-polish.test.ts` with the repo's source-reading convention:

```ts
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const themeSrc = readFileSync(resolve(__dirname, '../src/theme.css'), 'utf8');

describe('Card layout polish — shared patterns', () => {
  it('defines a page stack gap so sibling cards never touch', () => {
    expect(themeSrc).toMatch(/\.page-stack \{[^}]*flex-direction: column[^}]*gap: 20px/);
    expect(themeSrc).toMatch(/\.stack-col \{[^}]*min-width: 0/);
  });

  it('defines one card-header pattern (title left, action right)', () => {
    expect(themeSrc).toMatch(/\.card-head \{[^}]*justify-content: space-between[^}]*flex-wrap: wrap/);
    expect(themeSrc).toMatch(/\.card-head h2 \{ margin: 0; \}/);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- tests/card-layout-polish.test.ts`
Expected: FAIL — no `.page-stack` / `.card-head` rules in theme.css.

- [ ] **Step 3: Add the patterns to `src/theme.css`**

After the `.card h3` rule (~line 1251), add:

```css
.page-stack { display: flex; flex-direction: column; gap: 20px; }
.stack-col { display: flex; flex-direction: column; gap: 20px; min-width: 0; }
.card-head {
  display: flex; align-items: center; justify-content: space-between;
  gap: 10px; flex-wrap: wrap; margin-bottom: 12px;
}
.card-head h2 { margin: 0; }
```

And inside the existing `@media (max-width: 480px)` block (~line 1710), add
`.page-stack, .stack-col { gap: 16px; }` next to the `.card { padding: 16px }` rule.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -- tests/card-layout-polish.test.ts` → PASS.
Run: `npm run build` → passes (CSS-only change; existing class contracts untouched).

- [ ] **Step 5: Commit**

```bash
git add tests/card-layout-polish.test.ts src/theme.css
git commit -m "style(cards): add page-stack and card-head patterns"
```

### Task 2: Home card anatomy (DashboardView)

**Files:**
- Modify: `src/views/DashboardView.tsx` (KPI row ~282–308; columns ~312 & ~446; Trend header ~343–358; projection header ~379–398; Biggest/Emergency headers ~422–474; Savings goals ~493–500; SalaryInputCard ~671–675)
- Test: `tests/card-layout-polish.test.ts` (append a `Home` describe block)

**Interfaces:**
- Consumes: `.card-head`, `.stack-col` from Task 1.
- Produces: Spent-this-month sub-line (pace text, empty-state text below), goals list rows with class `home-goal`, Salary header inside its card. No later task depends on these internals.

- [ ] **Step 1: Write the failing test**

Append to `tests/card-layout-polish.test.ts` (add a `dashSrc` read at top alongside `themeSrc`):

```ts
describe('Card layout polish — Home', () => {
  it('gives Spent this month a sub-line, with an honest empty case', () => {
    expect(dashSrc).toMatch(/Spent this month[\s\S]{0,400}kpi-card-sub/);
    expect(dashSrc).toContain('No spending in the last 30 days');
  });

  it('puts the Monthly income title inside its card, not floating above it', () => {
    expect(dashSrc).not.toContain('<h2 className="section-title">Monthly income</h2>');
    expect(dashSrc).toMatch(/className="card-head"[^>]*>\s*<h2>Monthly income<\/h2>/);
  });

  it('lists savings goals on Home instead of an empty title-only card', () => {
    expect(dashSrc).toContain('home-goal');
    expect(dashSrc).toMatch(/Math\.min\(100, Math\.round\(/);
  });

  it('uses the shared column stack and card-head patterns', () => {
    expect(dashSrc).not.toContain("style={{ display: 'flex', flexDirection: 'column', gap: 20, minWidth: 0 }}");
    expect(dashSrc.match(/stack-col/g)?.length).toBeGreaterThanOrEqual(2);
    expect(dashSrc.match(/card-head/g)?.length).toBeGreaterThanOrEqual(4);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- tests/card-layout-polish.test.ts`
Expected: FAIL on all four Home assertions.

- [ ] **Step 3: Implement in `DashboardView.tsx`**

a) **Both columns:** replace the two identical inline wrappers (~312, ~446)
`<div style={{ display: 'flex', flexDirection: 'column', gap: 20, minWidth: 0 }}>`
with `<div className="stack-col">`.

b) **Spent sub-line** (inside the `hasTransactions` KPI card, after the value):

```tsx
<div className="kpi-card-sub">
  {projected > 0
    ? `~${formatMoney(dailyPace, base)}/day pace · ${formatMoney(projected, base)} proj.`
    : 'No spending in the last 30 days'}
</div>
```

(`dailyPace`/`projected` already computed at ~125–126; render conditions `hasTransactions` / `nw.hasData` unchanged, so a fresh vault still shows only the start card.)

c) **Card headers:** Recent transactions, Net Worth Trend, 6-month projection, Biggest Spending, Emergency fund — replace each header's inline
`style={{ justifyContent: 'space-between', alignItems: 'center', marginBottom: … }}`
row with `<div className="card-head">`, title/sub in the first child `<div>`, actions in the second. For the Trend header specifically, group the delta pill and Refresh button together in the right child (today they are siblings 2 and 3 of a space-between row). Recent transactions may keep its `ref`/`tabIndex` on the `<h2>` — only the wrapper changes.

d) **Salary card** (SalaryInputCard, ~671–675): delete the fragment + external
`<h2 className="section-title">Monthly income</h2>`; the card becomes:

```tsx
<div className="card">
  <div className="card-head"><h2>Monthly income</h2></div>
  …
```

e) **Savings goals card** (~493–500): keep the `savingsGoals?.length` gate and the "View goals" action (now the card-head right child), drop the stray `home-card-title` class from the section, and list each goal:

```tsx
{vault.savingsGoals.map((g) => {
  const pct = g.target > 0 ? Math.min(100, Math.round((g.funded / g.target) * 100)) : 0;
  return (
    <div className="home-goal" key={g.id}>
      <div className="row" style={{ marginBottom: 4 }}>
        <span className="grow small" style={{ fontWeight: 600 }}>{g.name}</span>
        <span className="small muted">{formatMoney(g.funded, base)} of {formatMoney(g.target, base)}</span>
      </div>
      <div className="bar" style={{ height: 5 }}><i style={{ width: `${pct}%` }} /></div>
    </div>
  );
})}
```

Add one CSS rule near `.home-summary` (~line 1762): `.home-goal + .home-goal { margin-top: 12px; }` — reuse the Budgets card's row/bar markup pattern above (~505–522) rather than inventing new styles.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -- tests/card-layout-polish.test.ts` → PASS.
Run: `npm run build` → passes. Run: `npm test` → exactly the one known baseline failure.

- [ ] **Step 5: Commit**

```bash
git add src/views/DashboardView.tsx src/theme.css tests/card-layout-polish.test.ts
git commit -m "style(home): unify KPI anatomy, card headers, goals list"
```

### Task 3: Activity card separation + form width cap

**Files:**
- Modify: `src/views/ExpensesView.tsx` (capture card ~519; breakdown card ~739–745)
- Modify: `src/theme.css` (one rule near `.home-start`, ~line 1748)
- Test: `tests/card-layout-polish.test.ts` (append an `Activity` describe block)

**Interfaces:**
- Consumes: `.page-stack` from Task 1.
- Produces: `.activity-capture` class (max-width 760px) on the capture card. Shared `TransactionForm` is NOT modified.

- [ ] **Step 1: Write the failing test**

```ts
describe('Card layout polish — Activity', () => {
  it('separates the capture and breakdown cards with the stack gap', () => {
    expect(expSrc).toContain('page-stack');
    expect(expSrc).toContain('className="card activity-capture"');
    expect(themeSrc).toMatch(/\.activity-capture \{[^}]*max-width: 760px/);
  });
});
```

(Add `expSrc` read at top, same pattern as `dashSrc`.)

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- tests/card-layout-polish.test.ts` → new assertion FAIL.

- [ ] **Step 3: Implement**

In `ExpensesView.tsx`: wrap exactly the two sibling cards — insert
`<div className="page-stack">` immediately before the capture card (~519) and
`</div>` immediately after the breakdown card's close (~745). Change the capture
card's class to `className="card activity-capture"`. Nothing else in the file
moves: the sort row and History cluster after the stack keep their order and
margins (pinned by `tests/expenses-layout.test.ts`).

In `theme.css`, near `.home-start`:

```css
.activity-capture { max-width: 760px; }
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -- tests/card-layout-polish.test.ts tests/expenses-layout.test.ts tests/expenses-breakdown.test.ts` → PASS.
Run: `npm run build` and full `npm test` → build passes; exactly the one known baseline failure.

- [ ] **Step 5: Commit**

```bash
git add src/views/ExpensesView.tsx src/theme.css tests/card-layout-polish.test.ts
git commit -m "style(activity): separate cards, cap capture form width"
```

### Task 4: Portfolio nav-size select + merged controls bar + FX bar

**Files:**
- Modify: `src/components/ThemedSelect.tsx` (props ~35–46, root render ~220–224)
- Modify: `src/views/InvestmentsView.tsx` (controls ~1362–1401; FX bar ~1404–1423)
- Modify: `src/theme.css` (`.tsel-compact` ~1356; coarse block ~1690; `.fx-bar` ~361; `.portfolio-nav` ~1794–1795)
- Test: `tests/card-layout-polish.test.ts` (append a `Portfolio controls` describe block)

**Interfaces:**
- Consumes: nothing from Tasks 1–3 (CSS-only neighbors).
- Produces: `ThemedSelect` prop `size?: 'nav'` → root class `tsel-nav`; CSS classes `.tsel-nav`, `.portfolio-controls`, `.controls-right`. Existing `compact` behavior unchanged.

- [ ] **Step 1: Write the failing test**

```ts
describe('Card layout polish — Portfolio controls', () => {
  it('renders the tools picker at nav size, not form-field size', () => {
    expect(invSrc).toContain('size="nav"');
    expect(themeSrc).toMatch(/\.tsel-nav \{[^}]*width: 210px/);
    expect(themeSrc).toMatch(/\.tsel-nav \.tsel-trigger \{[^}]*min-height: 36px/);
    expect(themeSrc).toMatch(/\.tsel-nav \.tsel-trigger \{[^}]*min-height: 44px/); // coarse-pointer rule
  });

  it('merges the control rows into one wrapping bar and keeps the overview gate', () => {
    expect(invSrc).toContain('portfolio-controls');
    expect(themeSrc).toMatch(/\.portfolio-controls \{[^}]*flex-wrap: wrap/);
    expect(invSrc).not.toContain('className="page-controls"');
    expect(invSrc).toContain("const overview = section === 'overview' && hasAccounts;");
    expect(invSrc).toContain('aria-label="Portfolio tools"');
  });

  it('stops the FX bar stranding its chips at the far right', () => {
    expect(themeSrc).not.toMatch(/\.fx-bar \{[^}]*space-between/);
  });
});
```

(Add `invSrc` read at top. The 44px assertion matches the rule inside the existing `@media (pointer: coarse)` block — put the new declaration there, not in a new media query.)

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- tests/card-layout-polish.test.ts` → new assertions FAIL.

- [ ] **Step 3: Implement**

a) **`ThemedSelect.tsx`:** add to `ThemedSelectProps` (after `compact`):
`/** Nav-size variant: matches segmented controls (36px trigger, fixed width via .tsel-nav). */ size?: 'nav';`
Destructure `size` in the component; root className becomes
`` `tsel${compact ? ' tsel-compact' : ''}${size === 'nav' ? ' tsel-nav' : ''}${open ? ' tsel-open' : ''}` ``.
Do not touch the inline `style` (compact-only) or any menu/portal logic.

b) **`theme.css`:**
- After `.tsel-compact .tsel-trigger` (~1356):
```css
.tsel-nav { width: 210px; flex: none; }
.tsel-nav .tsel-trigger { min-height: 36px; padding: 7px 12px; font-size: 13px; }
```
- Inside the existing `@media (pointer: coarse)` block (~1690): `.tsel-nav .tsel-trigger { min-height: 44px; }`
- `.fx-bar` (~361): remove `justify-content: space-between;` (chips flow left after the title).
- Replace `.portfolio-nav` rules (~1794–1795) with:
```css
.portfolio-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 16px; }
.portfolio-controls .controls-right { margin-left: auto; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
```
(Confirm no other file uses `.portfolio-nav` before deleting: `grep -rn portfolio-nav src`.)

c) **`InvestmentsView.tsx`:** restructure the two blocks (~1362–1401) into one bar:

```tsx
<div className="portfolio-controls">
  <div className="seg" role="group" aria-label="Portfolio views">…unchanged…</div>
  <ThemedSelect size="nav" …unchanged props… aria-label="Portfolio tools" />
  {overview && (
    <div className="controls-right">
      <div className="seg" role="group" aria-label="Display currency">…unchanged…</div>
      <div className="seg" role="group" aria-label="Chart mode">…unchanged…</div>
      <button className="btn ghost sm" onClick={live.refresh} …>…unchanged…</button>
    </div>
  )}
</div>
```

The bar stays inside the existing `{hasAccounts && (…)}` gate; display controls keep their overview-only visibility via the `{overview && …}` wrapper. Delete the old `.page-controls` div from this file (the class remains used by `DashboardView`). Do not move the FX bar or any gated section.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -- tests/card-layout-polish.test.ts tests/portfolio-section.test.ts` → PASS.
Run: `npm run build` → passes (new optional prop is type-safe). Run full `npm test` → exactly the one known baseline failure.

- [ ] **Step 5: Commit**

```bash
git add src/components/ThemedSelect.tsx src/views/InvestmentsView.tsx src/theme.css tests/card-layout-polish.test.ts
git commit -m "style(portfolio): nav-size tools select, one controls bar"
```

### Task 5: More menu grouped redesign

**Files:**
- Modify: `src/App.tsx` (`MORE_ITEMS` ~24–29; More tab render ~221–234)
- Modify: `src/theme.css` (replace `.more-list`/`.more-item` rules ~1785–1793)
- Test: `tests/card-layout-polish.test.ts` (append a `More menu` describe block)

**Interfaces:**
- Consumes: nothing.
- Produces: `MORE_ITEMS` entries gain `blurb: string`; CSS `.more`, `.more-card`, `.more-featured`, `.more-group-label`, `.more-row`, `.more-ico`, `.more-name`, `.more-blurb`. `openTab` routing and tab ids unchanged.

- [ ] **Step 1: Write the failing test**

```ts
describe('Card layout polish — More menu', () => {
  it('groups items with descriptions instead of one bare list', () => {
    expect(appSrc).toContain('Ask about your spending, holdings and plan');
    expect(appSrc).toContain('Your essentials buffer and coverage');
    expect(appSrc).toContain("Track what you're saving toward");
    expect(appSrc).toContain('Preferences, sync, export and security');
    expect(appSrc).toContain('more-group-label');
    expect(appSrc).not.toContain('more-list');
  });

  it('styles rows as icon-tile menu rows on token colors', () => {
    expect(themeSrc).toMatch(/\.more-row \{[^}]*min-height: 64px/);
    expect(themeSrc).toMatch(/\.more-ico \{[^}]*background: var\(--accent-soft\)/);
    expect(themeSrc).toMatch(/grid-template-columns: auto minmax\(0, 1fr\) auto/);
  });
});
```

(Add `appSrc` read at top. Copy the blurb strings below exactly — straight apostrophe in "you're".)

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- tests/card-layout-polish.test.ts` → new assertions FAIL.

- [ ] **Step 3: Implement**

a) **`App.tsx`:** add `blurb` to each `MORE_ITEMS` entry — Coach: `Ask about your spending, holdings and plan`; Emergency fund: `Your essentials buffer and coverage`; Savings goals: `Track what you're saving toward` (straight apostrophe in code); Settings: `Preferences, sync, export and security`.

Replace the More tab JSX (~221–234) with a stack: featured Coach card, `Planning` group label + card (Emergency, Goals), Settings card. Extract a small row renderer above `Shell` to avoid repeating row markup three times:

```tsx
function MoreRow({ item, featured }: { item: (typeof MORE_ITEMS)[number]; featured?: boolean }) {
  return (
    <button type="button" className={`more-row${featured ? ' more-featured' : ''}`} onClick={…}>
      …
    </button>
  );
}
```

(`onClick` needs `openTab(item.id)` — pass an `onOpen` prop from Shell instead of closing over it: `MoreRow({ item, featured, onOpen })` calling `onOpen(item.id)`.) Row body:

```tsx
<span className="more-ico"><item.ico size={20} /></span>
<span className="more-txt">
  <span className="more-name">{item.label}</span>
  <span className="more-blurb">{item.blurb}</span>
</span>
<IChevron size={16} />
```

Page structure:

```tsx
<div className="page-head"><h1 className="page-title">More</h1></div>
<div className="more">
  <div className="card more-card more-featured-card"><MoreRow item={coach} featured onOpen={openTab} /></div>
  <div className="more-group-label">Planning</div>
  <div className="card more-card"><MoreRow item={emergency} … /><MoreRow item={goals} … /></div>
  <div className="card more-card"><MoreRow item={settings} … /></div>
</div>
```

Resolve items by id from `MORE_ITEMS` (`MORE_ITEMS.find(i => i.id === 'coach')!` pattern or explicit references — builder's choice, keep ids/labels/icons sourced from the one array).

b) **`theme.css`:** delete `.more-list` / `.more-item` rules; add in their place (near `.home-start` block):

```css
.more { max-width: 640px; display: flex; flex-direction: column; gap: 14px; }
.more-card { padding: 6px 0; }
.more-featured-card { border-color: color-mix(in srgb, var(--accent) 35%, var(--card-border)); }
.more-group-label { font-size: 11px; font-weight: 700; letter-spacing: 1px; text-transform: uppercase; color: var(--muted); margin: 6px 2px 0; }
.more-row {
  display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 12px;
  width: 100%; min-height: 64px; padding: 12px 16px; text-align: left;
  color: var(--text); font: inherit; background: none; border: 0; cursor: pointer;
}
.more-row + .more-row { border-top: 1px solid var(--line); }
.more-row:hover .more-name { color: var(--accent); }
.more-ico { width: 40px; height: 40px; border-radius: 12px; display: grid; place-items: center; background: var(--accent-soft); color: var(--accent); flex: none; }
.more-txt { min-width: 0; display: flex; flex-direction: column; }
.more-name { font-weight: 650; font-size: 15px; }
.more-blurb { font-size: 12.5px; color: var(--muted); margin-top: 1px; line-height: 1.35; }
```

(Featured row min-height: `.more-featured { min-height: 72px; }` — add if the featured row should stand taller than 64px; spec allows either, pick the taller.)

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -- tests/card-layout-polish.test.ts tests/error-boundary.test.ts` → PASS (the ErrorBoundary contexts for the More sub-pages are untouched).
Run: `npm run build` → passes. Full `npm test` → exactly the one known baseline failure.

- [ ] **Step 5: Commit**

```bash
git add src/App.tsx src/theme.css tests/card-layout-polish.test.ts
git commit -m "style(more): grouped menu cards with descriptions"
```

### Task 6: Full verification + browser walkthrough

**Files:** none expected. Fixes found here are small CSS/JSX corrections made in the task that owns the surface, then this gate re-runs.

- [ ] **Step 1: Build + full suite**

Run: `npm run build` → passes.
Run: `npm test` → record totals; the invariant is exactly one failing file: `tests/store-extended.test.ts` (device-handle localStorage failure). Any other failure stops the ship — fix in the owning task, not here.

- [ ] **Step 2: Browser check against the owner's screenshots**

Run: `npm run dev` (localhost:5173) with synthetic/local data only — use a fresh browser profile or incognito so no real vault data is touched. Compare against the three screenshots in the spec conversation:

- **Home, desktop + 360px:** KPI cards equal anatomy (no empty middle); Monthly income title inside its card; Trend header title-left / delta+Refresh-right on one baseline; goals listed with bars.
- **Activity, desktop:** visible gap between capture and breakdown cards; form fields capped at 760px; Save button no longer edge-to-edge. Phone: full-width form, cards still separated.
- **Portfolio:** one controls bar; tools dropdown the same height as the segmented controls and its portal menu still opens, selects, and closes on Escape/outside-click (covered by existing ThemedSelect behavior — visual confirm only). FX chips in one left-aligned flow.
- **More, desktop + phone:** featured Coach, Planning group, Settings utility card; blurbs wrap inside rows at 360px; chevrons never clipped.
- **Light theme:** toggle Light on Home + More — icon tiles and featured border use tokens and remain legible.

- [ ] **Step 3: Update the spec status + commit**

Edit the spec header `Status: awaiting approval` → `Status: approved · implemented (<date>)`, then:

```bash
git add docs/superpowers/specs/2026-12-15-card-layout-polish-design.md
git commit -m "docs: mark card layout polish implemented"
```
