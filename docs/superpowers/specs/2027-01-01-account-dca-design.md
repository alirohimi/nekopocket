# Account-aware DCA
Approved outcome: align the calculator and Neko chat with the latest recorded account valuation and executable deposit destinations, including multi-sleeve robo portfolios.
- Use shared display valuation (statement/manual/estimate provenance preserved); never silently fall back to old sleeve totals when an account valuation exists.
- For uniquely mapped target classes across investment accounts including a multi-class robo account, sum its class targets and water-fill at account level, without sells. Treat unknown/overlapping destinations as the existing class-based model, explicitly rather than guessing.
- Project the robo deposit across configured sleeve weights where complete; otherwise use current tracked mix as a labeled estimate. Scale sleeve marks to the account total, never promise broker execution at those weights. No private data hard-coded, no transactions or DB changes.
- Exclude reserves, cash accounts and duplicate subviews. Fail closed on incomplete valuation. Both UI and chat use same computation.
- Alternatives: tweaking rounding cannot correct denominator; class-only planner cannot model one deposit; account-aware planning with conservative mapping is preferred. Verify synthetic balances, rounding, mixed allocations and regressions.
