# Market Intelligence Agent Implementation Plan
> **For agentic workers:** use superpowers:executing-plans (native), test-first per task.
**Goal:** Ground chat on dated, source-attributed market facts and local portfolio maths.
**Architecture:** typed public market request/result, bounded read-only adapter and evidence renderer; compose with local plan in CoachView. Validated symbols and source provenance cross public market boundary, never account identifiers, units, balances, prior turns or user message.
**Tech Stack:** TypeScript, React, Vitest, existing public market data feeds.
**Spec:** docs/superpowers/specs/2026-12-29-market-intelligence-design.md
## Global Constraints
No new subscriptions, provider credentials or order placement. Private vault values remain local.
## Review Focus
- Missing/false timestamps, stale quotes and previous close.
- Exact ETF versus model sleeve, invalid ticker, unexpected currency.
- Mixed private allocation plus market entry and contextual follow-up.
- Partial results, failed feeds, concurrent requests, privacy and vault change.
## Tasks
1. Add tests for resolveMarketPlan, createMarketTools and renderMarketEvidence; run red. Implement typed asset resolution, public quote/history/FX tools, validation and explicitly dated rendering. Run tests.
2. Add tests for compound plan composition and prior asset follow-up. Extend capital deployment to accept market evidence; wire the public market branch into CoachView with pending state and current vault guard, no AI text sending for private answers. Run tests.
3. Run targeted + complete web/backend suites, build, verify live data availability separately. Record limitations. Validate staging first; promote only verified release.
