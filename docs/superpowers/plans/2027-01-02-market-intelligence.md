# Market Intelligence Implementation Plan
> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task; native execution approved. Steps track progress.

**Goal:** Portfolio-specific market evidence and plan health with a single local calculator.
**Architecture:** Canonical registry + public observations, private valuation reducer, shared local dashboard/Ask Neko renderer. Long-history sources are gated until data rights and coverage established.
**Tech Stack:** React, TypeScript, Vitest, existing live-data context and encrypted vault.
**Spec:** docs/superpowers/specs/2027-01-02-market-intelligence-design.md

## Global constraints
No trades, subscriptions, vault/cloud data transfer, fabricated values, duplicated capital or provider calls outside scope. Preserve current portfolio math, existing signed shortcut, source provenance and production user data. No market-derived imperative recommendation until tested/licensed; no promises of prediction.

## Review focus
- ETF wrapper must not imply stock exposure; unknown ETF, stablecoin, gold miner separate.
- Post-deposit cash belongs in denominator, not BTC; unresolved balance prevents portfolio percentages.
- Stale, future, sparse or wrong-currency bars never compute misleading indicators.
- Two users' distinct targets and exposure; no default target/cap invented.
- Chat explicit new topic versus prior plan/quote; same local numbers, no cloud vault leakage.

### Task 1 — Registry & metrics
Create src/insights/marketProfiles.ts and src/insights/marketIndicators.ts; tests/market-insights.test.ts.
- [ ] RED known identities/unknown wrappers and duplicate/sparse/invalid bars; correct 200/252/365 window and 30 returns.
- [ ] Implement resolveMarketProfile(symbol,class), computeMarketIndicators(series,profile,now).
- [ ] GREEN focused tests; source labels, no numeric results when evidence insufficient.

### Task 2 — Private snapshot and decision policy
Create src/insights/marketInsights.ts. Consume eligibleDeploymentHoldings, select existing explicit targets, quote snapshots, contribution dates and reconciliation, optional user caps. Shared model summary, card facts, scenario known impacts, coverage, plan checks. Explicit monthly contributions, no guessed budget. Block exact exposure on unresolved review.
- [ ] RED owner mix 80/15/5 stress result 33.5%, unknown ETF no full estimate, cash inclusion, 4k ledger, pending review, distinct user, cap breach.
- [ ] Implement buildMarketInsights(ctx,now,publicEvidence) and renderMarketInsights(model,locale).
- [ ] GREEN all focused tests.

### Task 3 — Public evidence & UI
Create src/insights/marketEvidence.ts, src/views/MarketInsightsPanel.tsx; modify navigation/portfolioTabs.ts, views/InvestmentsView.tsx, ai/localVaultAnswers.ts, views/CoachView.tsx only as necessary. Keep new provider access disabled unless rights verified. Reuse existing public quote and one-month history APIs with explicit user action; no extra requests for arbitrary private instruments. Add public-source historical import interface, strict validation and no unverified data pretending fresh. Subject snapshots private only; quote source dates explicit. 
- [ ] RED UI rendering empty/known/pending/stale/modal/mobile and Ask Neko explicit market-insights followups, no cloud routing.
- [ ] Implement Portfolio > Market Insights, shared local chat output, user cap control, descriptive risk simulation and supporting evidence. 
- [ ] GREEN focused integration, typecheck and UI viewport check.
### Task 4 — Regression and release
- [ ] Full suite serial and build. Review changed paths against 64f0a733 exact known source.
- [ ] Authorized data rights check, bounded free live probes; unsupported longer data / unavailable markets fail closed.
- [ ] Isolated staging synthetic UAT; verify signed shortcut unchanged and exact bundle/production project isolation. 
- [ ] Production owner-informational mode only on quality gates; no automatic or generalized individualized recommendations before licensing review, no backend mutation unless required and approved.
- [ ] Verify production exact source and live bundle; update Activity.
