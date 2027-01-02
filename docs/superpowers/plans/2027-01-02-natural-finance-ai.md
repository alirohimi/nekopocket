# Natural Finance AI Implementation Plan
> **For agentic workers:** Use superpowers:executing-plans, test-first.
**Goal:** Provider-generated financial discourse with accurate local data.
**Architecture:** Existing contextual planner and local calculators supply typed evidence; explicit per-chat consent allows a separate bounded provider synthesis call. Provider response remains freeform except verifiable numeric fact references. Fail closed and keep artifact/task state local.
**Tech stack:** React/TypeScript, existing Vitest and Supabase edge adapters.
**Spec:** docs/superpowers/specs/2027-01-02-natural-finance-ai-design.md

## Constraints
No real data used in staging, no raw vault/identifiers/labels/ledger rows, retain current privacy default, no new provider/subscription; do not enable consent for real accounts.
## Review focus
- No consent / changed connection / lock / switching chat / pending response.
- Correct combined vs investment totals; pending cash not double counted.
- Retirement goal/horizon retained without replay of earlier template.
- Unsupported provider response or fabricated facts fail closed.
- Legacy protocol and privacy tests remain green.

## Tasks
- [ ] Add tests for closed evidence schema, reference validation, scope and privacy. Observe RED. Implement natural finance evidence contract, client-side projector, response renderer. GREEN.
- [ ] Add backend tests for consent, tainted fields, provider routing and no private context on old request. Observe RED. Wire broker, runtime, native/compat adapters and typed client. GREEN.
- [ ] Add mounted chat tests (opt-in/off, portfolio -> reserve -> feedback -> retirement, lock/revoke). Observe RED. Hook synthesis after verified task and persist the task state, retain fallback; concise UI disclosure. GREEN.
- [ ] Full frontend and backend regression, build; inspect allowlisted changes; synthetic actual-provider UAT, staging and production if passed.
