# Unify OmniFlow’s displayed investment values

**Scope:** Read-only financial presentation in the existing app. No new provider, integration, statement upload, vault migration, payment, or changes to recorded deposits, balances or historical capture logic. Production deployment follows the existing approved GitHub and Cloudflare flow after verification.

1. Test a pure valuation selector with the fixed synthetic StashAway portfolio, unaffected assets and excluded sleeves. Include missing quotes/FX, a newer manually entered broker value, and a later recorded contribution.
2. Implement one display valuation and provenance: broker statement (as-of), estimated market close (as-of), manual snapshot or tracker, stale/missing. Retain the last statement if applicable and fresher than the manual snapshot; don't overwrite storage or pretend an estimate is live broker data.
3. Share the same live market state across Home, Portfolio and Coach, and use the same selected totals. Preserve existing snapshot calculations and holding-level calculators. Provide source and date in the account views and only the minimal existing portfolio data in Coach.
4. Run focused plus complete test suite and production build, smoke with synthetic mobile data, verify current main, deliver through a reviewed change, and verify the deployed production assets/UI.
