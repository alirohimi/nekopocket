# Market Briefing V2 Implementation Plan
> **For agentic workers:** Use superpowers:executing-plans task-by-task. Steps use checkbox syntax.
**Goal:** Readable decision-first market insights with actual exposure navigation, validated history and an interactive crash simulator.
**Architecture:** Retain existing private valuation/evidence model. Add isolated public chart validators, shared scenario math and scoped presentation components. No production ledger writes.
**Tech stack:** React 18, TypeScript, SVG, CSS, Vitest.
**Spec:** docs/superpowers/specs/2027-01-02-market-briefing-redesign.md
## Global constraints
Existing owner pilot, privacy, quote identity, calculation guards and bounded fixed-basket polling preserved. No new fetches, financial action, public fixture or dependencies. Exact-path release against latest d741220; dirty local checkout is preserved, source blobs compared against remote. User approved continuous native execution through production.
## Review focus
Unknown holdings and reconciliation forbid precise loss; invalid or mismatched price history cannot be plotted; duplicate and sparse points do not imply coverage; 1Y unavailable for short series; actual instrument quote separated from reference; zero-cap stays visible; scenario updates never persist.
### Task 1: shared analysis and chart data
- [x] RED tests/market-briefing.test.ts for scenario total, unknown/blocked, invalid shock, actual vs estimated, distinct weights, observed chart points, identity/currency/future/duplicates/coverage.
- [x] Implement src/insights/marketBriefing.ts (scenario preset constants, scenario result, typed observed price chart validation and available range/window), use shared calculateScenario in marketInsights.ts. Extend marketIntelligence.ts history with validated bounded points; marketEvidence already stores history, source/asOf.
- [x] GREEN focused market tests and existing math/chat tests.
### Task 2: accessible interaction UI
- [x] RED DOM tests for selected holdings, chart date/range, missing and stale evidence, scenario sliders, disabled unknown, navigation link; preserve prior static tests.
- [x] Implement src/views/MarketInsightsPanel.tsx, src/components/MarketPriceChart.tsx, src/views/marketBriefing.css and optional onReview via InvestmentsView showSection('overview'). Add plain briefing, allocation strip, selected details, scenario loss attribution.
- [x] GREEN focused UI and integration tests.
### Task 3: verification and rollout
- [x] Full tests, production build; review exact source paths, ensure no credential files or synthetic fixtures published.
- [x] Isolated synthetic browser UAT phone/desktop, dark/light, no overflow; interactive controls and scope. Inspect actual screenshot; refine spacing.
- [ ] Deploy safe approved exact source; verify Cloudflare production build and live owner view read-only. Stop monitor and complete activity.

## Evidence ledger
- Task 1 complete: RED stubs observed expected failures, GREEN domain and market regression; malformed upstream history now fails closed.
- Task 2 complete: RED UI tests observed 3 missing interactions, GREEN all; subsequent target-drift and invalid-history red/green passed.
- Task 3 in progress: full 1155 passed, 2 skipped, clean typecheck/build (pre-existing PDF/chunk warnings). Synthetic desktop/light and 390px/320px browser-iframe tests verified portfolio selection, chart date/range, scenario loss, pending review and navigation. Compact number wrap/contrast tightened after visual review; final build passed and staging 320px and 390px verified without horizontal overflow; compact amounts now stack cleanly.
