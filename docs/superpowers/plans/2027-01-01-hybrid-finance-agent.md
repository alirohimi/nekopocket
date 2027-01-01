# Hybrid finance agent Implementation Plan

> For agentic workers: use superpowers:executing-plans; test before implementing each step.

Goal: build an AI-driven public-finance task loop with private local calculation facts and a stable order-plan artifact.
Architecture: normalized provider tool choice, typed client-side execution, restricted public evidence continuation, authoritative local renderer; no private payload expansion.
Tech stack: existing TypeScript, React, Vitest, JS Edge Function broker and all provider adapters.
Spec: docs/superpowers/specs/2027-01-01-hybrid-finance-agent-design.md

## Constraints
No new provider, account action, paid probe, trade or production deployment. No private data in semantic or continuation payload. 2 logical AI calls at most. Do not change independent Apple Pay or DCA behavior.
## Review focus
Missing/invalid artifact, invalid model action/URLs/numbers, previous plan from different topic, explicit new budget supersedes old, provider outage; test exact and held-out variants.

## Task 1: typed private order artifact
- Test exact MYR order levels and quantities, same-price follow-up, previous rules-only legacy artifact, invalid/untrusted or unrelated data.
- Extract one entry calculation function, adapt current renderer to use the same data, persist typed artifact in encrypted CoachMessage, resolve last relevant artifact and format exact quantity without network.
- Verify targeted market and artifact tests.
## Task 2: bounded semantic protocol
- Test tool enum and rejected extra fields; test actual compatible adapter shape, runtime validation and no private fields in model payload.
- Introduce a hybrid tool policy and strictly bounded semantic task descriptor. Add public evidence / purpose request schema for continuation; backend provider prompt gives instruction vs price examples and tells model to write concise evidence-grounded narrative. No arbitrary private context.
- Verify all Edge function tests and existing client interface.
## Task 3: agent loop + UI
- Test model-directed multi-turn flow, current typed consent, no model access to prior private artifacts and public feed no budget.
- Add isolated coordinator: semantic request, validated choice, optional read-only local tool execution, public-only continuation, local rendering. Authoritative local override for private tasks and known numerical constraints. Fallback on invalid provider/response; do not overwrite accurate prior values.
- Wire into CoachView preserving scope, pending and consent; feature flag allows staging qualification before wider use.
- Verify exact sequence and cross-topic/held-out cases.
## Task 4: verification
- Full web, edge suites, typecheck, build. Report mock vs real provider evidence. Keep changes local until separate user approval to stage deploy/probe.
