# Account-aware DCA Implementation Plan
> Execute test-first, inline, verify before any release.
Goal: shared account-aware deposit planner.
Spec: docs/superpowers/specs/2027-01-01-account-dca-design.md
- [ ] Red: synthetic robo + BTC test where statement/account balance differs from tracked sleeve values. Assert exact account deposits and both chat and planner agreement.
- [ ] Green: shared valuation selection; uniquely mapped account targets; projected sleeve weights and explicit estimated labels; fallback for missing/overlapping mappings.
- [ ] Verify: focused tests, full suite, production build. Review no financial mutations, no secrets, no private fixtures in published code; release only exact reviewed files.
