# Portfolio Section Dropdown Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Replace the Portfolio view's always-on stack of sections with one themed dropdown that shows the dashboard plus exactly one selected section.

**Architecture:** `src/views/InvestmentsView.tsx` switches from a 4-value `manageTab` state to one `PageSection` state; the "Manage Portfolio" heading and its 4 subtab buttons become a single `ThemedSelect`; the rebalancer and breakdown blocks move into the existing `manageRef` wrapper so every selected section renders directly under the dropdown; the KPI cards and allocation grid stay ungated.

**Tech Stack:** React 18 + TypeScript + Vite, existing `ThemedSelect`, Vitest source-level tests (node environment, no DOM).

**Spec:** `docs/superpowers/specs/2026-12-13-portfolio-section-dropdown-design.md`

## Global Constraints

- No new dependencies. No changes to data, stores, calculations, or section markup — only render gating and render position.
- Reuse `ThemedSelect` (`src/components/ThemedSelect.tsx`); never a native `<select>`.
- `tests/disclosure.test.ts` reads this file's source and must keep passing: it asserts `<Disclosure id="accounts"`, `<Disclosure id="add-holding"`, and that add-holding's first `</Disclosure>` appears before `[...grouped.entries()]`. Never reorder or delete those.
- `src/theme.css` `.subtabs` rules stay — `ExpensesView` still uses them.
- Do not rename the existing `type PortfolioSection = 'satellite' | 'cash' | 'more'` (line ~99); the new type is `PageSection`.
- Verification gate after every task: `npm run build` passes, and `npm test` shows exactly one failing file — the pre-existing `tests/store-extended.test.ts`.
- Baseline at `main` (383fe5b): `1 failed | 471 passed (472)`, 42 files. This plan adds 5 tests → expect `1 failed | 476 passed (477)`, 43 files.
- Never run `db:reset`, `db:wipe`, or any destructive DB command — the local Postgres holds real encrypted data.
- Code and comments in English; comments explain *why*.

## Review Focus

1. **Selected section renders above the dropdown.** The rebalancer and breakdown currently sit *before* the dropdown's position, so picking "Capital Rebalancer" would change content above the chart where the user isn't looking. Pinned by Task 2's ordering test (`section === 'rebalancer'` index > dropdown index).
2. **Dashboard disappears when a section is picked.** KPI cards and allocation grid must stay visible under `overview` and under every other selection. Pinned by Task 1's `not.toContain("{section === 'overview'")` assertion (no code path hides the dashboard) and Task 3's browser check.
3. **Jump-to-Add flows break.** Header "+ Add Account / Holding", "+ New Account", the row action "Add holding to this account", and "+ Add Holding" must still select Add and smooth-scroll to `manageRef`. Pinned by Task 1's `setSection('add')` / no-`manageTab` assertions and Task 3's browser check.
4. **Disclosure regression.** Moving blocks must not reorder `<Disclosure id="add-holding">` relative to `[...grouped.entries()]`. Pinned by the full-suite run in Task 3.
5. **Empty data renders empty shells.** With zero invest rows or zero accounts, the moved sections must render nothing rather than an empty panel. Pinned by Task 2's guard-preservation test.

---

### Task 1: Section state, dropdown, dropdown-driven Manage tabs

**Files:**
- Modify: `src/views/InvestmentsView.tsx` — module scope (~line 99-106), state (~line 160), `jumpToAdd` (~line 1383), subtab row (lines 2161-2177), gates/handlers (lines 2179, 2419, 2424, 2495, 2595, 2693, 2697)
- Create: `tests/portfolio-section.test.ts`
- Commit: design doc + this plan

**Interfaces:**
- Consumes: `ThemedSelect` props (`value: string`, `onChange: (value: string) => void`, `options: { value: string; label: string }[]`, `'aria-label'?: string`); existing `manageRef`.
- Produces: `type PageSection`, `const [section, setSection]`, the dropdown row with `aria-label="Portfolio section"` inside `<div ref={manageRef}>`. Task 2 relies on these names.

- [x] **Step 1: Commit the design doc and plan**

```bash
git add docs/superpowers/specs/2026-12-13-portfolio-section-dropdown-design.md docs/superpowers/plans/2026-12-13-portfolio-section-dropdown.md
git commit -m "docs: portfolio section dropdown design + plan"
```

- [x] **Step 2: Write the failing test `tests/portfolio-section.test.ts`**

```ts
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

/**
 * Regression guard: the Portfolio view used to render every section at
 * once (rebalancer, chart, breakdown table, four Manage tabs) — a wall
 * of content users had to scroll to find anything. It now shows the
 * dashboard plus exactly one section picked from a single ThemedSelect.
 * Source-level, same approach as disclosure.test.ts (node environment).
 */
const here = dirname(fileURLToPath(new URL(import.meta.url)));
const invSrc = readFileSync(join(here, '..', 'src', 'views', 'InvestmentsView.tsx'), 'utf8');

describe('Portfolio section dropdown', () => {
  it('drives the page from one section state that defaults to the dashboard', () => {
    expect(invSrc).toContain("type PageSection = 'overview' | 'rebalancer' | 'breakdown' | 'accounts' | 'add' | 'tools' | 'fire';");
    expect(invSrc).toContain("const [section, setSection] = useState<PageSection>('overview');");
    expect(invSrc).not.toContain('manageTab');
  });

  it('offers all seven sections in one themed dropdown', () => {
    expect(invSrc).toContain('aria-label="Portfolio section"');
    for (const v of ['overview', 'rebalancer', 'breakdown', 'accounts', 'add', 'tools', 'fire']) {
      expect(invSrc).toContain(`value: '${v}'`);
    }
  });

  it('gates every Manage tab on section and never gates the dashboard', () => {
    expect(invSrc).toContain("{section === 'accounts' && (");
    expect(invSrc).toContain("{section === 'add' && (");
    expect(invSrc).toContain("{section === 'tools' && (");
    expect(invSrc).toContain("{section === 'fire' && (");
    expect(invSrc).not.toContain("{section === 'overview'");
  });

  it('routes every jump-to-Add flow through setSection', () => {
    expect(invSrc).toContain("setSection('add')");
    expect(invSrc).not.toContain('setManageTab');
  });
});
```

- [x] **Step 3: Run the test to verify it fails**

Run: `npm test -- tests/portfolio-section.test.ts`
Expected: FAIL — `type PageSection` / `useState<PageSection>` not found, `manageTab` still present.

- [x] **Step 4: Implement the state, type, dropdown, gates, and handlers in `src/views/InvestmentsView.tsx`**

1. Module scope — directly after the `SECTION_META` block (~line 106), before `BUCKET_PALETTE`:

```ts
/** Which single section the page shows below the dashboard — one dropdown
 *  replaces the old always-on stack of sections (design 2026-12-13). */
type PageSection = 'overview' | 'rebalancer' | 'breakdown' | 'accounts' | 'add' | 'tools' | 'fire';
```

2. Replace the state line (~160):

```ts
const [section, setSection] = useState<PageSection>('overview');
```

3. Replace the whole heading + subtabs row (lines 2161-2177, from `<div className="row" style={{ margin: '24px 0 12px'…>` through its closing `</div>`) with:

```tsx
        <div className="row" style={{ margin: '24px 0 12px', flexWrap: 'wrap', gap: 10 }}>
          <label className="field" style={{ maxWidth: 420 }}>
            <span>Section</span>
            <ThemedSelect
              value={section}
              onChange={(v: string) => setSection(v as PageSection)}
              options={[
                { value: 'overview', label: 'Overview (dashboard only)' },
                { value: 'rebalancer', label: 'Capital Rebalancer' },
                { value: 'breakdown', label: 'Portfolio Breakdown' },
                { value: 'accounts', label: `Accounts & Holdings (${vault.accounts.length})` },
                { value: 'add', label: 'Add Account / Holding' },
                { value: 'tools', label: 'Reserve, Goals & Auto-Invest' },
                { value: 'fire', label: 'FIRE & Projection' },
              ]}
              aria-label="Portfolio section"
            />
          </label>
        </div>
```

4. Rewrite every remaining `manageTab` reference (7 occurrences): the four gates `{manageTab === 'X' && (` → `{section === 'X' && (`, and the four `setManageTab('add')` → `setSection('add')` (in `jumpToAdd` ~1384, "+ New Account" ~2424, the row action ~2495, "+ Add Holding" ~2595). After this, the identifier `manageTab` must not appear in the file.
5. Update the stale comment above the wrapper (line ~2159, `MANAGE PORTFOLIO (CLEAN TABBED WORKSPACE)`) to `SECTION PICKER + SELECTED SECTION` so it describes what is there now.

- [x] **Step 5: Run the test to verify it passes**

Run: `npm test -- tests/portfolio-section.test.ts`
Expected: PASS, 4 tests.

- [x] **Step 6: Typecheck and build**

Run: `npm run build`
Expected: `tsc -b && vite build` succeeds with no errors.

- [x] **Step 7: Commit**

```bash
git add tests/portfolio-section.test.ts src/views/InvestmentsView.tsx
git commit -m "feat(portfolio): one dropdown picks the section under Portfolio"
```

---

### Task 2: Move the rebalancer and breakdown under the dropdown

**Files:**
- Modify: `src/views/InvestmentsView.tsx` — move block at lines 1573-1799 and block at lines 2049-2157 into `<div ref={manageRef}>`
- Test: `tests/portfolio-section.test.ts` (append 2 tests)

**Interfaces:**
- Consumes: `section`, `setSection`, `PageSection`, and the dropdown row from Task 1.
- Produces: source order — dashboard grid, then dropdown, then `{section === 'rebalancer' …}`, then `{section === 'breakdown' …}` — asserted by the new tests.

- [x] **Step 1: Append the failing tests to `tests/portfolio-section.test.ts`**

```ts
  it('renders the gated sections below the dropdown and the dashboard above it', () => {
    const dropdown = invSrc.indexOf('aria-label="Portfolio section"');
    expect(dropdown).toBeGreaterThan(invSrc.indexOf('MAIN 2-COL GRID'));
    expect(invSrc.indexOf("{section === 'rebalancer' &&")).toBeGreaterThan(dropdown);
    expect(invSrc.indexOf("{section === 'breakdown' &&")).toBeGreaterThan(dropdown);
  });

  it('keeps the empty-data guards on the moved sections', () => {
    expect(invSrc).toContain("{section === 'rebalancer' && investRows.length > 0 &&");
    expect(invSrc).toContain("{section === 'breakdown' && accountRows.length > 0 &&");
  });
```

- [x] **Step 2: Run the tests to verify the new ones fail**

Run: `npm test -- tests/portfolio-section.test.ts`
Expected: FAIL — `{section === 'rebalancer' &&` not found (the rebalancer is still ungated above the dropdown).

- [x] **Step 3: Move both blocks into `<div ref={manageRef}>` and gate them**

1. Cut the rebalancer block — from its comment `{/* ==================== CAPITAL DEPLOYMENT REBALANCER ==================== */}` through the closing `})()}` (currently lines 1573-1799) — and paste it inside `<div ref={manageRef}>`, immediately after the dropdown row, keeping the block's current indentation. Its opening line becomes:

```tsx
      {section === 'rebalancer' && investRows.length > 0 && (() => {
```

2. Cut the breakdown block — from `{/* ==================== COMPLETE PORTFOLIO BREAKDOWN TABLE ==================== */}` through its closing `)}` (currently lines 2049-2157) — and paste it directly after the rebalancer block, same indentation. Its opening line becomes:

```tsx
      {section === 'breakdown' && accountRows.length > 0 && (
```

3. Resulting order inside the wrapper: dropdown row → rebalancer → breakdown → the four existing `{section === 'add|accounts|fire|tools' && (` blocks. Leave those four untouched; section JSX order outside the wrapper (header, FX bar, banner, KPI cards, allocation grid) is unchanged.

- [x] **Step 4: Run the tests to verify they pass**

Run: `npm test -- tests/portfolio-section.test.ts`
Expected: PASS, 6 tests.

- [x] **Step 5: Typecheck and build**

Run: `npm run build`
Expected: succeeds — a botched JSX move fails here.

- [x] **Step 6: Commit**

```bash
git add src/views/InvestmentsView.tsx tests/portfolio-section.test.ts
git commit -m "feat(portfolio): show only the selected section under the dropdown"
```

---

### Task 3: Full verification

**Files:** none modified (unless a fix is needed).

- [x] **Step 1: Full test suite against the baseline**

Run: `npm test`
Expected: `1 failed | 476 passed (477)` across 43 files. The single failure is `tests/store-extended.test.ts` → "persists a per-user device handle…" (pre-existing: `localStorage` undefined under node). If `tests/disclosure.test.ts` fails, a Disclosure string or its order was disturbed — restore it, do not edit the test.

- [x] **Step 2: Build**

Run: `npm run build`
Expected: passes.

- [x] **Step 3: Browser smoke check**

Run `npm run dev` in the background and open `http://localhost:5173` with the `/browse` skill. Verify:

- Landing shows KPI cards + allocation chart, dropdown reads "Overview (dashboard only)".
- Each of the 7 options renders its section directly below the dropdown; switching away clears the previous one (never two at once).
- Header "+ Add Account / Holding" scrolls to the dropdown with "Add Account / Holding" selected.
- Inside Accounts, "+ New Account" and the row action "Add holding to this account" both switch the dropdown to Add.
- No console errors.

- [x] **Step 4: Commit any fix-ups (skip if `git status` is clean)**

```bash
git add -A
git commit -m "fix(portfolio): section dropdown smoke-check fixes"
```
