# StashAway Malaysia daily estimate activation

Use the deployed statement workflow without re-importing. This is a dated
market estimate, not broker sync or a replacement for Portfolio totals.

- Validate the initial public listing basket (StashAway Malaysia published
  listings, issuer confirmation, and quote-feed metadata). Fetch a fixed basket
  independent of the user's holdings. Unknown or ambiguous listings never
  receive an estimate.
- Extend the existing public Yahoo chart relay only with a bounded five-day
  range for that basket. Preserve every existing one-day request and auth
  setting. Validate raw daily closes and exchange time, exclude unfinished
  sessions, intersect prices and dated USD–MYR references. Never use the
  broad-index normalizer, latest FX fallback, stale values, or partial totals.
- On PDF selection, discover reconciled portfolio labels using both tables. Preselect a single match, otherwise offer a list. Require explicit confirmation of the destination OmniFlow account. Do not save during extraction.
- Show the result near the saved statement and account card. Refresh when the
  portfolio is open, with shared public-data caching. Show unavailability
  clearly. Don't change holdings, starting capital, or portfolio/P&L totals.
- Verify synthetic contract tests plus browser flow, publicly observable
  market-data endpoints (no user records), CI and exact production assets.

Sources: [StashAway MY ETF listings](https://www.stashaway.my/r/stashaways-etf-selection),
[iShares listing information](https://www.ishares.com/uk/individual/en/products/253743/ishares-core-s-p-500-ucits-etf-fund),
[SPDR GLDM](https://www.spdrgoldshares.com/usa/gldm/),
[SPDR GLD](https://www.spdrgoldshares.com/usa/gld/),
[Frankfurter reference rates](https://frankfurter.dev/).
