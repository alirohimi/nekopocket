# NekoPocket agent architecture: research before design (2027-01-01)

## Observed failure and baseline

Production release 6272f3b. A user requested three illustrative BTC/MYR buy limits for RM1,900, then asked how to input each in Hata. The response repeated entry prices rather than explaining order execution. A read-only synthetic routing probe reproduced the failure. No live AI provider calls, account data, trades or production changes were made.

| Fixture purpose | Baseline route | Desired intent |
|---|---|---|
| How to set buy limit on Hata? How do I input each one? | market / entry | procedure using prior order artifact |
| How do limit orders work? | cloud | education |
| Why those three prices? | market / entry | explanation of prior artifact |
| What is the current BTC price? | market / quote | latest sourced quote |
| Give me three lower buy limits for BTC | market / entry | new calculation |
| How many BTC would this buy? | cloud | local calculation using prior order |
| How can I cancel this order? | cloud | explanation, never execute |
| Compare a limit and market order | market / entry | comparison |
| Align monthly portfolio with 4k total | local | private DCA calculation |

The probe inspected actual application routing, not a model evaluation. Five paths do not produce a guarantee of the intended response: three wrongly recalculate, while quantity and cancellation reach a stateless cloud path. This is not evidence of a measured provider quality score.

### Code audit

- `src/ai/marketConversation.ts`: entry patterns conflate requesting a price with operational or explanatory language. Replays context from text plus limited typed lookup descriptors, not an immutable calculation artifact.
- `src/ai/coachMarketRouter.ts`: locally routes explicit numerical intent, and replaces ordinary cloud replies in active market context with a generic clarification. A larger keyword list would not address the structural mismatch.
- `src/views/CoachView.tsx`: successful local market tools return via composeMarketAnswer before the model can see tool results. The broker can propose one local tool but there is no continuation call with an approved tool result. This is an incomplete tool loop rather than an end-to-end reasoning agent.
- `src/ai/marketIntelligence.ts`: numeric calculations, timestamped quotes, and source URLs are valuable deterministic functions; presentation is currently tightly coupled to calculation.
- `src/ai/coachCloudContext.ts`: explicit, limited eligible cloud history protects the vault. Do not bypass it by silently sending prior local messages or holdings. Any new context-sharing contract must be separately disclosed and authorized.
- `supabase/functions/neko-ai`: four provider adapters and strict broker request allowlist are useful foundations. Compatible model support for tools, continuation, structured output, and rate limits must be verified using the actual configured endpoint, not assumed from the protocol name.

## Primary source research

1. [OpenAI: function calling](https://developers.openai.com/api/docs/guides/function-calling) — select and validate a declared tool, execute in the application, return its result associated with the call, and continue until the model produces a final answer. Use typed narrow schemas and application-derived IDs. Strict schema compliance does not prove correct financial semantics.
2. [Anthropic: building effective agents](https://www.anthropic.com/research/building-effective-agents) — start with the smallest working architecture, let models direct flexible tasks, use deterministic workflows where the result is predictable, add complexity only when shown to help.
3. [Anthropic: context engineering](https://www.anthropic.com/research/effective-context-engineering-for-ai-agents) — manage relevant context over turns; use bounded, just-in-time references instead of sending every message or replaying arbitrary assistant text as facts.
4. [Anthropic: writing effective tools](https://www.anthropic.com/research/writing-tools-for-agents) — small, well-described, purpose-oriented tools with meaningful compact results and clear errors; evaluate the actual model's tool choices.
5. [Google: function calling](https://ai.google.dev/gemini-api/docs/function-calling) — model requests typed functions, an application executes and returns results, including compositional calls. A provider adapter should normalize this lifecycle, not assume all APIs express it identically.
6. [OpenAI: guardrails and human review](https://developers.openai.com/api/docs/guides/agents/guardrails-approvals) — separate input, output and per-tool safeguards; least-privilege tool calls and human approval for financial writes. NekoPocket should not execute trades.
7. [OpenAI: evaluation best practices](https://developers.openai.com/api/docs/guides/evaluation-best-practices) — use representative multi-turn tasks, deterministic checks for tool and numeric correctness, human-calibrated quality rubrics, and repeat before and after changes. Existing green unit tests alone cannot certify actual model behavior.

## Implications for the design discussion (not an approved design)

- Template-only patch has low cost but will keep failing on novel intentions. Fully model-driven private finance is conversational but incompatible with current vault privacy and numeric integrity if it receives all data by default.
- The promising option is a single hybrid, tool-using agent: bounded semantic planning for eligible cloud queries, typed local facts/artifacts and policy checks, deterministic calculation, model-generated explanatory answer grounded in approved public tool inputs or opaque local references, validated local rendering.
- For the initial price question, keep exact quote provenance, arithmetic and previous order values in encrypted context. For follow-up execution instructions, resolve the previous artifact instead of regenerating a quote. The model explains what to do with price/quantity/total fields; the device renders exact fields from the artifact. If a new authorized public evidence contract is added later, the model can reason over verified public results. No raw vault values, history, credentials or account IDs in cloud payloads without explicit consent. Do not represent private financial values with model-generated guesses.
- Design a provider capability benchmark using synthetic conversations and at least one actual configured-provider staging run subject to explicit quota/cost authorization. Foundation: one agent plus typed tools; multiple agents or a new framework only if evals demonstrate need.
- Release gate: 100% deterministic financial arithmetic, no unauthorized payload fields, no trade or account writes; all critical exact incident regressions pass; held-out multilingual, paraphrased, corrections, new-session, mixed intents and outage cases; score actual model relevance and groundedness separately from unit tests. Record baseline before change, repeated model runs where affordable, and stage validation before production.

No product code has been changed as part of this research.
