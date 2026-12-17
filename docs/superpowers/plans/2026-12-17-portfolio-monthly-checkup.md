# Portfolio Monthly Checkup Implementation Plan

> For agentic workers: use superpowers:executing-plans and verify the real Portfolio UI.

**Goal:** Show what each investment balance is based on and which items need review.
**Design:** One read-only Portfolio tool with issues first, the existing shared valuation in the vault's base currency, and the source date when available. Statement-backed, estimate, manual, and needs-review are distinct. No new calculations, price services, account writes, AI, background processing, or payment changes.
**Validation:** Test freshness/unknown classifications and the real view with synthetic accounts and a StashAway statement. Verify tool persistence, mobile layout, CI, and the production bundle.
