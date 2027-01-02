# Contextual private finance agent Implementation Plan
> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.
**Goal:** Correct multi-turn finance reasoning with a private canonical fact registry and provider-driven validated task planning.
**Architecture:** One versioned local task frame, semantic planner and bounded tool registry. Retain existing deterministic investment, spending and market engines as tools/offline fallback, with unified scope facts; cloud receives only current consented typed question with enum-only context, never exact vault numbers.
**Tech Stack:** TypeScript/React/Vitest, existing Supabase Edge JS provider adapters.
**Spec:** docs/superpowers/specs/2027-01-02-contextual-private-finance-agent-design.md
## Global Constraints
No new dependencies, provider changes, vault writes other than chat, raw history/ledger disclosure, or transaction actions; max 40 synthetic live provider calls approved. Exact-path source release, latest base ffb4ef8. Preserve existing encrypted thread limit, legacy compatibility, account isolation.
## Review Focus
- Reserve account uniqueness, missing FX/unknown values, overlap, pending amounts and target key aliases.
- Context scope changes, independent topic transitions, old/failed turns, typo and non-English queries.
- Invalid model plan, unsupported operations, invented money/currency, provider failures and user switching.
- Provider compatibility (schema and strict fallback), no private balances/names or history in new payload.
- Preserve original capital/order artifact; no re-logging or trading.
### Task 1: canonical facts
Files: src/insights/privateFinanceSnapshot.ts, src/ai/portfolioResilience.ts, src/insights/marketInsights.ts, tests/contextual-finance-snapshot.test.ts.
- [x] RED synthetic snapshot tests: investment 60,000 + reserve 30,000 = 90,000; pending already included, reserve excluded from investable; duplicate account or unverifiable reserve blocks combined; target aliases equity-us etc map same as Market Insights; P/L withheld if pending.
- [x] Implement buildPrivateFinanceSnapshot(ctx, now) returning typed verified or unavailable facts; reuse eligibleDeploymentHoldings and target bucket mapping, reserve account valuations; render combined/assets/P&L locally; reuse target math.
- [x] GREEN focused and existing finance tests.
### Task 2: typed semantic plan contract
Files: supabase/functions/neko-ai/contextualAgent.mjs/.d.mts, broker.mjs, providers.mjs, src/services/nekoAiClient.ts, contextual agent backend/client tests.
- [x] RED contract tests enum-only context, malformed/extra fields, general education vs private operations, provided tool call and strict JSON fallback; legacy path unchanged.
- [x] Implement validated scope/operation/transition/period/presentation plan. Route contextual-agent-v1 in client and broker; native functions across all adapters + strict JSON fallback. New request carries no numbers from vault or prior prose.
- [x] GREEN backend and client tests.
### Task 3: coordinator and state
Files: src/ai/contextualFinanceAgent.ts, src/domain/types.ts, src/views/CoachView.tsx, tests/contextual-finance-coordinator.test.ts and mounted chat tests.
- [x] RED frozen scripts: portfolio review → include reserve → advice → retirement → horizon; allocation → round → HATA order; spending → another topic; model failure, locked vault, different thread, spoofed artifact. Independent holdouts and direct/mounted UI tests.
- [x] Implement validated state frame, migration from verified local turns and scope reducer, unified tool dispatch. Preserve current exact numeric tool outputs as read-only engines; model chooses semantic operation and structure, local renderer attaches facts. Connect semantic planner to eligible unresolved personal/continuation requests; recognized deterministic operations and offline fallback continue to work; guard freeform fallback from claiming private facts. Include no-amount/no-raw-history planner path. Save artifact only from verified tool output.
- [x] GREEN full focused, backend and app suite; build, inspect payloads.
### Task 4: release qualification
- [x] Compare frozen synthetic multi-turn evaluation to reported failures; verify no unresolved critical failures. Repeat real provider staging with at most 40 approved synthetic calls. Document precise pass/fail, calls, latency, evidence. No actual account records modified.
- [ ] Deploy backward-compatible production backend, exact allowlisted commit and production bundle verification. Staging edge v17, canonical stage app uploaded and bundle verified; production deployment pending.

## Stage qualification
- Actual configured staging provider: 15 calls, first 9/11 passed, two context errors identified and fixed; 3/3 rechecks (including Indonesian) and 1/1 retirement-horizon holdout passed. 13 unique scenarios passing after repair. Model capability is not guaranteed on arbitrary future queries.
- Frontend: 1,218 passed, 3 skipped (live model probe is opt-in and run separately; other two existing skips). Backend: 69 passed. Final staging production-mode build and canonical bundle verified. Lock/reopen async response invalidation tested. Disposable staging user and local credentials removed.
- No vault balances, names or private history in planner payloads; no real financial records changed.
