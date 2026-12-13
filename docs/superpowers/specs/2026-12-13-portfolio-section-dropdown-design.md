# Portfolio Section Dropdown — Design Doc

Date: 2026-12-13 · Status: approved · implemented (feat/portfolio-section-dropdown) · Size: small change (short design)

## Intent & why

The Portfolio screen renders everything at once — header, FX bar, 4 KPI cards,
capital rebalancer, allocation donut + inspector, the full breakdown table, and
four "Manage Portfolio" tabs — so the user scrolls through all of it and loses
track of where things are. The owner wants a simpler screen: one dropdown that
picks which submenu shows under Portfolio, instead of a wall of content.

## Goals

- **Landing view = dashboard only**: header, FX bar, override banner (when
  relevant), 4 KPI cards, allocation donut/pie + inspector.
- **Section picker directly under the KPI cards** — above the tall allocation
  dashboard so it is visible without scrolling (amended after the first live
  pass: below the dashboard it landed off-screen on real data). It selects
  exactly one extra section, rendered directly below the picker:
  Overview (nothing extra) · Capital Rebalancer · Portfolio Breakdown ·
  Accounts & Holdings · Add Account/Holding · Reserve, Goals & Auto-Invest ·
  FIRE & Projection.
- The allocation dashboard (Asset Allocation donut/pie + Combined Portfolio
  inspector + Target Strategy) shows only under Overview; picking any other
  section hides it, so the page holds just the picker + that section (the
  4 KPI cards stay visible).
- Existing jump flows keep working: header "+ Add Account / Holding",
  "+ New Account", and the per-row "Add holding to this account" action all
  select Add and smooth-scroll to the section bar.
- Survives an empty vault; no data, calculation, or store changes — only what
  is on screen and when.

## Non-goals / anti-goals

- No redesign of the section contents themselves — each keeps its current
  markup; only the gating changes.
- No new dependencies, no backend, no migration, no changes to other views.

## Constraints (from the codebase)

- Single view file: `src/views/InvestmentsView.tsx` (~2,700 lines).
- `tests/disclosure.test.ts` asserts source facts about that file:
  `<Disclosure id="accounts"`, `<Disclosure id="add-holding"`, and that the
  add-holding `</Disclosure>` appears before `[...grouped.entries()]`. Keep
  those strings and their order intact.
- Reuse `ThemedSelect` (the app's themed dropdown, `src/components/ThemedSelect.tsx`)
  — no native `<select>`.
- `.subtabs` CSS in `src/theme.css` stays; `ExpensesView` still uses it.
- Verification gate: `npm run build` + `npm test` against the known baseline
  (exactly one pre-existing failure: `tests/store-extended.test.ts`).

## Approaches considered

- **A — dropdown replaces the whole page.** Shortest, but you land on a nearly
  empty screen and lose the at-a-glance dashboard. *Rejected.*
- **B — dashboard always visible, one dropdown picks one tail section.**
  Keeps "how am I doing?" instant; the long tail becomes one choice at a time.
  **Chosen.**
- **C — only the 4 Manage buttons become a dropdown.** Smallest diff, but does
  nothing about the wall of content above them. *Rejected.*

## The parts of the how

- Replace `manageTab` with a single `section` state:
  `'overview' | 'rebalancer' | 'breakdown' | 'accounts' | 'add' | 'tools' | 'fire'`,
  default `'overview'`.

```
header (title · currency seg · chart seg · Refresh · +Add)    always
FX bar (+ Match Broker Value)                                 always
override broker-lock banner                                   when relevant
4 KPI cards                                                   always
allocation donut/pie + inspector                              always
[ Section: <ThemedSelect> ]                                   always
  └─ exactly one of: none (Overview) · Rebalancer · Breakdown ·
     Accounts & Holdings · Add · Reserve/Goals · FIRE         selected
modals                                                        as today
```

- The dropdown sits inside the existing `manageRef` block — where the
  "Manage Portfolio" heading and 4 subtab buttons are today — directly above
  the selected content, so a change renders immediately below it (no
  scroll-jump needed). `aria-label="Portfolio section"`.
- Labels: `Overview` · `Capital Rebalancer` · `Portfolio Breakdown` ·
  `Accounts & Holdings (N)` (live account count, as today) ·
  `Add Account / Holding` · `Reserve, Goals & Auto-Invest` ·
  `FIRE & Projection`.
- Drop the "Manage Portfolio" heading and the 4 subtab buttons; subtabs
  markup/CSS remain for `ExpensesView`.
- `jumpToAdd()` and the three in-page jump handlers switch to
  `setSection('add')` + smooth-scroll to `manageRef`, as they do today.
- The rebalancer keeps its `investRows.length > 0` guard, ANDed with
  `section === 'rebalancer'`; the breakdown table gets the same pattern.
  Section JSX order is unchanged, so the Disclosure regression test still holds.

## What's left to the builder

Implementation per the plan (written after this doc is approved): edit the
render gates in `InvestmentsView.tsx`, run `npm run build` + `npm test`, and
check the flow in the browser.
