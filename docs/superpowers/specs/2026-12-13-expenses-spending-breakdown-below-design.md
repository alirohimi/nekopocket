# Expenses — Spending Breakdown below the capture card — Design Doc

Date: 2026-12-13 · Status: approved by user (option A) · Size: small change (short design)

## Intent & why

On the Expenses & Cashflow page the SpendingBreakdown rendered in the right
column of the `.grid-2`, beside the capture form card. It has no `.card`
frame and its content (hero, biggest cost, by-category donut + drill rows,
14-day trend, payment-method chips, top merchants, budgets) is much taller
than the capture form, so the two columns don't align on the row.

## Goals

- The SpendingBreakdown sits below the capture card, full width (option A).
- Both blocks share the same card chrome (the breakdown currently has none).
- Render order unchanged: capture card → SpendingBreakdown → sort row → History.

## Non-goals / anti-goals

- No change to the SpendingBreakdown internals, its engine, or its tests.
- No other views touched.

## Constraints (from the codebase)

- `tests/expenses-breakdown.test.ts` pins: the `<SpendingBreakdown` JSX
  (props in order: `expenses`, `budgets`, `baseCurrency`) must appear before
  the History section-title.
- `tests/expenses-layout.test.ts` pins: the sort row must be between the
  breakdown and History.
- Removing the `.grid-2` wrapper is required (with a single child, the
  ≥768px two-column rule would halve the capture card's width).

## The parts of the how

- In `src/views/ExpensesView.tsx`: drop the `.grid-2` wrapper (and its
  `minWidth: 0` inner div) around the capture card + SpendingBreakdown.
- Wrap the `<SpendingBreakdown>` in a `<div className="card">` so it has the
  same card frame as the capture card.
- JSX order stays: capture card, then the breakdown card, then the sort row,
  then History.

## What's left to the builder

Edit `src/views/ExpensesView.tsx`, run `npm run build` + `npm test`
(baseline: exactly one pre-existing failure, `tests/store-extended.test.ts`),
and check the page in the browser.
