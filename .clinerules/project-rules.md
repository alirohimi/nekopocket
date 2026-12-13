# Cline rules — omniflow-web

This repo keeps one authoritative rule set: **`/AGENTS.md`** at the project root.

**Before your first edit in a session, read `AGENTS.md` and follow it.** It holds
the architecture constraints, commands, the verified test baseline, conventions,
and the "don't" list. The same file is read automatically by OpenCode, so
anything you learn that future agents need belongs there — not here.

Three hard stops restated inline so they survive a skipped read:

1. **Client-side only.** No backend, API routes, or server code. Supabase
   (auth + PostgREST), a Yahoo quote relay, and the adacode LLM relay are the
   only network targets, and all are configured via `VITE_*` env vars.
2. **Plaintext financial data never leaves the device.** Vault payloads are
   AES-256-GCM ciphertext (`src/security/vault.ts`); send ciphertext only.
3. **Never run destructive DB commands without explicit permission in the
   current message** — `npm run db:reset`, `supabase` volume deletion,
   `DROP`/`TRUNCATE`, migration resets. The local Postgres may hold real user
   data. Propose a non-destructive fix first.

Before saying work is done: run `npm run build` for TS changes and `npm test`,
then compare with the baseline recorded in `AGENTS.md` (1 known pre-existing
failure in `tests/store-extended.test.ts`).
