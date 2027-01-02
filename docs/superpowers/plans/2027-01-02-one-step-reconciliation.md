# One-step reconciliation implementation plan

> Required execution: native executing-plans; no unrequested subagents.

**Goal:** Update an existing account's actual broker balance or holdings, then reconcile credited contributions in one guided form.
**Architecture:** Pure prepare/apply functions implement atomic snapshot transitions; a single vault-store mutation validates the same snapshot identity; UI previews values and expressly confirms coverage.
**Stack:** Existing React/TypeScript/Vitest encrypted vault.
**Spec:** docs/superpowers/specs/2027-01-02-one-step-reconciliation-design.md

## Constraints
- Existing contribution ledger and net capital preserved; no broker transaction.
- Pending deposits must be explicitly confirmed credited; no invented fill or price.
- Managed snapshot preserves market tracking when possible, otherwise uses labeled broker value.
- Direct account explicitly records total units, cost basis and cash including reserved order funds; no duplicate cash.
- Mobile accessible; all local; tests use synthetic fixtures.

## Task 1: Domain and persistence
Create src/insights/guidedReconciliation.ts; add optional account request marker, store method. 
- [ ] Tests: direct snapshot with cash reserved, filled units + cost, no double counting, repeat command, stale/cross-account errors, invalid/missing inputs, uncredited deposit block.
- [ ] RED then implement pure preview/apply; use real portfolio builder and calibration.
- [ ] Test managed broker total, next market move, unavailable quote safe broker value, statement precedence.
- [ ] Run domain tests; wire atomic vault store and confirm persistence.

## Task 2: Mobile guided UI
Create src/components/InvestmentReconcilePanel.tsx; wire Portfolio header and per-account actions; replace misleading Mark reflected action with guided route.
- [ ] RED interaction tests for pending card, selected account, current holdings and cash fields, preview, cancel, consent, save & idempotent confirmation.
- [ ] Implement modal/preview and explicit coverage check, verify form guards and no accidental save if invalid.
- [ ] Verify existing UI and full regression; build; review changes and synthetic UAT.

## Release
Verify exact source changes against current production d240615, no unrelated files, synthetic staging UAT. Request specific production release approval if necessary; never modify owner's real data during testing.
