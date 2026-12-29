# Market Intelligence Agent
Approved scope: give Neko chat a reusable public-market tool layer, multi-intent answers, and reliable private portfolio calculations; no new subscriptions or transaction tools.
## Approaches
A quote-only hotfix is inexpensive but perpetuates first-match routing. The selected approach resolves market intents, executes typed read-only market tools, validates and renders source/timestamp/currency evidence, and composes it with existing private calculations. Where compatible AI tool selection is available it can request tools, but private vault inputs and results must never leave the device. Unknown or unsupported market data is explicitly unavailable.
## Requirements
- On-demand known crypto, listed equity/ETF, gold reference and FX queries; exact symbol/venue labels. Never substitute broad indexes for actual ETF price. Distinguish indicative, previous close, delayed and current snapshots. Never misrepresent cached data or fetch time as market time.
- Use available existing public feed routes, with bounded requests, validated finite values, timestamps, currency, cache and honest partial results. Historical 24h/7d/30d math only when supported; no invented price movements or causal claims.
- Compose quote/history evidence with existing local capital plan and follow-ups. Hypothetical execution scenarios, not order placement or peak prediction.
- Natural answer language, compact source-attributed information, and private context/history retained locally. No new key or paid feed.
- Test fake feeds, wrong ticker/currency, timestamp, stale/unavailable, closed market, malformed results, compound intent, follow-up and privacy. Staging before production; verify provider availability independently of synthetic tests.
