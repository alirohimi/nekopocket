# StashAway multi-portfolio import

**Goal:** Detect portfolio rows from one StashAway Malaysia monthly PDF without a USD-only restriction.

**Design:** Parse the PDF locally. Match exact portfolio names, scope holdings to their own detail sections, and reconcile readable MYR and USD investment and cash balances against the MYR summary. If a valid dated summary is present but the product has no matching details or a different reporting currency or table, offer **Monthly report only**. Do not use it for current account values, or treat mismatched or ambiguous records as safe. A known cash balance without daily valuation data is a dated record only.

1. Exercise mixed-currency, cash, and summary-only fixtures, same-name duplicate sections, invalid detail balances, cash account saves, and duplicate imports.
2. Add the currency-aware parser, explicit report-only and cash review states, and non-destructive persistence. Keep the save button gated by confirmation.
3. Run PDF.js extraction, preview/save, full tests, and a responsive browser smoke check. Release only after checks pass.

No database migrations, paid services, or real statements are needed. Additional statement languages or PDF layouts may require redacted samples.
