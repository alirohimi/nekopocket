# Card Layout Polish — Design Doc

Date: 2026-12-15 · Status: approved · implemented 2026-12-15 (cherry-picked to main, deployed to Cloudflare Pages production) · Size: small change (short design)

## Intent & why

Codex's first-use pass (`a8002fd`, branch `codex/first-use-ux`) simplified the
flows and navigation, and that structure stays. What still looks unpolished is
the visual layer, confirmed in the owner's screenshots of the live webview:

- **Home:** the "Spent this month" KPI card is a tall empty box (equal-height
  stretch, no sub-line); the "Monthly income" label floats detached between
  cards; the Net Worth Trend header crams title, Refresh, and delta pill into
  one row; left/right columns fall out of rhythm.
- **Activity:** the capture card and the Spending Breakdown card touch — they
  are sibling `.card`s with `margin: 0` and no gap (`ExpensesView.tsx:519,739`),
  so they read as one giant card. The form fields and full-width Save button
  stretch the whole 1240px desktop width.
- **Portfolio:** the "Portfolio tools" jump dropdown is a full-size form
  control (48px tall, 260px wide) next to 32px segmented buttons; controls
  scatter across three rows; the FX bar's `space-between` strands its chips at
  the far right with an empty middle.
- **More:** one plain list card (`App.tsx:221`, `.more-list`) — four bare rows,
  no descriptions, no grouping; it reads as an unfinished page.

Root cause: no shared card-stack gap, no shared card-header pattern, and nav
bars reuse full-size form controls. The design tokens are fine and stay.

## Goals

- Every card on Home / Activity / Portfolio controls / More follows one
  anatomy: consistent stack gap, card header = title (+sub) left, one action
  right, KPI = label / value / sub always present.
- Cards never touch each other; no detached floating labels between cards.
- Portfolio's tools dropdown matches the segmented controls beside it in
  height and looks like a nav control, not a form field.
- More reads as a grouped menu: featured Coach, a Planning group
  (Emergency fund, Savings goals), and Settings as a separate utility row —
  each row with an icon tile, title, one-line description, and chevron.
- No behavior, data, calculation, or store changes. Empty-vault states keep
  working exactly as today.

## Non-goals / anti-goals

- No reordering of major sections (that's approach B, rejected below).
- No desktop dropdown for "More" in the topnav — it still opens the More page.
- No new components library, fonts, colors, or dependencies.
- No changes to Settings, Coach, Emergency, or Goals panels beyond what the
  shared card-header/stack classes naturally give them where already applied.
- Don't "fix" the pre-existing `tests/store-extended.test.ts` failure.

## Constraints (from the codebase)

- `src/theme.css` is the design system (~1800 lines). `.card` has `margin: 0`;
  spacing between stacked cards must come from a wrapper gap, not new margins
  on `.card` (many views rely on the current contract).
- `tests/expenses-layout.test.ts` pins: `.section-title` margins
  (`28px 2px 12px`, 24px under 480px), `.hist-sort { margin-top: 8px }`,
  `.hist-filters` margins, the exact History count-row JSX string, and render
  order breakdown → sort row → History heading. Keep all of them.
- `tests/investments-layout.test.ts` pins account-card/portfolio class names —
  restyle only the control wrappers (`.portfolio-nav`, `.page-controls`,
  `.fx-bar`), not `.acc-card` / `.pf-table-*` internals.
- `ThemedSelect`'s existing `compact` variant force-caps width at 110px inline
  (`ThemedSelect.tsx:223`) — built for dense table rows, unusable for the
  Portfolio tools select. A nav-size variant is needed (below).
- Verification gate (AGENTS.md): `npm run build` + `npm test` against the
  known baseline — exactly one pre-existing failure
  (`tests/store-extended.test.ts`, localStorage under node env).

## Approaches considered

- **A — targeted polish, keep Codex's structure (chosen by owner).** Add the
  shared stack/header patterns, fix each screenshot's root cause in place.
  Lowest regression risk; every reported problem is addressed.
- **B — full reorder of every screen.** Higher ceiling, but re-opens flows
  Codex just simplified and breaks layout tests that pin structure. Rejected.
- **C — spacing-only patch.** Gaps + smaller dropdown only; Home's uneven
  cards and the empty More page remain. Rejected as insufficient.

## The parts of the how

### Shared patterns (theme.css)

- `.page-stack`: flex column, `gap: 20px` (16px under 480px, matching `.card`
  padding shrink). Used wherever sibling cards stack at page level.
- `.card-head`: flex, `align-items: center`, `justify-content: space-between`,
  `gap: 10px`, `flex-wrap: wrap`, `margin-bottom: 12px`; title/sub in a plain
  first child `<div>`, actions in a second child. Replaces the repeated inline
  `style={{ justifyContent: 'space-between', alignItems: 'center', marginBottom: … }}`
  rows on Home cards. `.card h2` default styling stays for cards not migrated.

```
.card-head
├── <div><h2>…</h2><p class="small muted">…</p></div>
└── actions (one button / pill group)
```

### Home (`DashboardView.tsx`)

- KPI row: both cards get the full anatomy. "Spent this month" gains a sub-line
  from data already computed: daily pace + projected month
  (`~{sym}{dailyPace}/day · ~{sym}{projected} proj.`, formatted like the
  existing summary text). Equal-height stretch then reads as intentional.
- `.home-summary` keeps flex, but KPI cards no longer rely on
  `justify-content: space-between` distribution — label/value/sub flow
  top-down with the existing internal margins.
- Net Worth Trend + 6-month projection headers use `.card-head`; the delta
  pill and Refresh button group together in the right child (two flex
  children total, no three-way squeeze).
- Salary card: move "Monthly income" inside the card as its header
  (`.card-head` with the existing title text); delete the external
  `<h2 className="section-title">` so nothing floats between cards.
- Savings goals card: actually list the goals — name, `funded / target`
  (`SavingsGoal` fields in `domain/types.ts:298`), thin progress bar — with
  "View goals" as the header action. Today it renders only a title + button.
- Left/right columns: replace the two identical inline
  `style={{ display:'flex', flexDirection:'column', gap:20, minWidth:0 }}`
  wrappers with one `.stack-col` class (same declarations) — visual identity
  unchanged, duplication gone. *(Builder's call, marked as such.)*

### Activity (`ExpensesView.tsx`)

- Wrap the capture card and the Spending Breakdown card in `.page-stack` so
  they sit 20px apart instead of touching. Everything after (sort row,
  History cluster) stays outside the stack, untouched — the layout tests pin
  that order and those margins.
- Cap the capture card's form width: `.activity-capture { max-width: 760px }`
  on the card (left-aligned, like `.home-start`), so Amount/Merchant/Save no
  longer stretch edge-to-edge on desktop. The shared `TransactionForm`
  component itself is unchanged (Home's modal reuses it at 720px).

### Portfolio controls (`InvestmentsView.tsx` + theme.css)

- Merge the three control rows into one wrapping bar:
  `[Overview | Accounts & holdings seg] [Portfolio tools select] …… [currency seg] [Donut | Pie seg] [Refresh]`
  — nav/view controls left, display controls right (`margin-left: auto` group),
  wrapping whole groups on narrow widths. The currency/chart/Refresh group
  currently renders inside the `overview` gate; it moves into the same bar
  markup but keeps its render condition. *(Builder's call on exact grouping
  markup; the visual contract is one aligned baseline.)*
- Tools select gets a nav-size variant: extend `ThemedSelect` with a
  `size="nav"` prop (cleaner than overloading `compact`, whose inline 110px
  cap fights the width) → CSS `.tsel-nav`: width 210px, trigger
  `min-height: 36px`, font 13px; under `pointer: coarse` the trigger is 44px
  to match the coarse `.seg button` rule. `.portfolio-nav .tsel` width rule
  is removed/replaced by the variant.
- FX bar: drop `justify-content: space-between`; title + chips + Match Broker
  Value button flow left-aligned in one wrapping row with 8px gaps. The
  button keeps `.btn ghost sm` but at chip height in this context
  (align-self: center) — no more empty middle third.

### More menu (`App.tsx` + theme.css)

- `MORE_ITEMS` gains a `blurb` per item (static text, no new data wiring):
  Coach — "Ask about your spending, holdings and plan"; Emergency fund —
  "Your essentials buffer and coverage"; Savings goals — "Track what you're
  saving toward"; Settings — "Preferences, sync, export and security".
- Structure (replaces the single `.more-list` card):

```
More                                    (page-head, unchanged)
┌ Coach featured card ───────────────────┐   icon tile · title · blurb · chevron
└────────────────────────────────────────┘
PLANNING                                 (group label)
┌─ Emergency fund ──────────────────────┐   icon tile · title · blurb · chevron
├─ Savings goals ───────────────────────┤   (divider between rows)
└───────────────────────────────────────┘
┌ Settings ──────────────────────────────┐   utility row, own card
└────────────────────────────────────────┘
```

- CSS: `.more-group-label` (same voice as `.section-title`, margin
  `20px 2px 10px`); `.more-row` = grid `auto minmax(0,1fr) auto`, gap 12,
  min-height 64, padding 12px 16px; `.more-ico` = 40px rounded tile,
  `var(--accent-soft)` bg, accent icon; title 15px/650, blurb 12.5px muted,
  both ellipsis-safe. Hover: card border → accent (existing `.more-item:hover`
  color shift is dropped in favor of the row-icon tile treatment).
  Featured Coach row: taller (min-height 72) with accent border tint
  (`color-mix` accent 35% into card-border, same trick as `.rebalancer-card`).
- Container max-width 640px, left-aligned like the rest of the content column.
  Mobile: full width, rows stay ≥64px tall (touch-friendly).

## What's left to the builder

- Exact class names beyond those specified, and whether `.stack-col` replaces
  both Home column wrappers or only the pattern is extracted.
- Wording polish of the four More blurbs (meaning fixed above).
- Whether the Portfolio display-controls group keeps its `overview`-only
  render condition in the merged bar (it must not appear on sections where it
  is meaningless — preserve today's gating semantics).
- Implementation order per the plan written after approval: theme.css patterns
  → Home → Activity → Portfolio controls → More, build + test after each step
  against the known baseline, then a browser check at desktop and phone
  widths against the three screenshots.
