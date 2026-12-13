# AGENTS.md — OmniFlow Web

Single source of truth for AI agents working in this repo. OpenCode reads this
file automatically; Cline reaches it through `.clinerules/`. Add rules here,
not in per-tool files — if a tool-specific file disagrees with this one, this
one wins.

## What this is

- React 18 + TypeScript + Vite **PWA**. Client-side only — there is no API
  route, no SSR, no server code. Never introduce a backend service; the only
  network targets are Supabase (auth + PostgREST), a Yahoo quote relay, and the
  adacode LLM relay.
- **Zero-cost constraint**: no paid dependencies or hosted services. Don't add a
  package when platform APIs or existing deps already cover it.
- Financial data is encrypted client-side (AES-256-GCM, `src/security/vault.ts`).
  **Plaintext financial data must never reach Supabase or any relay** — only
  ciphertext rows and metadata go over the wire. Treat every new field as
  ciphertext-by-default.
- Local-first: the app must work with no `VITE_SUPABASE_*` env vars set
  (local-only mode); cloud sync is an optional layer on top.

## Commands

| Command | Purpose |
|---|---|
| `npm run dev` | Vite dev server on :5173 |
| `npm run build` | `tsc -b && vite build` — also the typecheck gate (no separate typecheck script) |
| `npm test` | `vitest run`, only files matching `tests/**/*.test.ts` |
| `npm run test:watch` | Vitest watch |
| `npm run db:start` / `db:stop` / `db:reset` | Local Supabase stack (needs Docker/colima) |

Vitest runs with `environment: 'node'` and 30s timeouts — not `happy-dom`. Tests
that need a DOM mock it inside the file.

## Verification before claiming done

- TS/TSX changed → run `npm run build`.
- Run `npm test` and compare against the **known baseline**, measured 2026-12-13
  at `main` (`383fe5b`): `1 failed | 471 passed (472)`, 42 files. The single
  failure is `tests/store-extended.test.ts` → "persists a per-user device
  handle…" (`localStorage` is undefined under the node environment). The totals
  grow as tests are added — the invariant that matters is exactly one failing
  file, and that it is that one.
- That failure is pre-existing. Don't fix it as a drive-by, and don't report it
  as a regression. If the failure count changes, state before/after numbers.
- Report real command output. Never claim a pass you didn't see.

## Layout

```
src/store/store.tsx      single app store + provider (state lives here)
src/services/            all I/O; supabase.ts is the one backend switch
src/services/cloudVault.ts  encrypted vault row persistence + keepalive flush
src/security/vault.ts    crypto (AES-256-GCM)
src/ai/                  LLM integration; resolveLlm.ts picks provider/creds
src/views/               screens; src/components/ shared UI
src/domain/              types + seed data
supabase/migrations/     0001–0007, applied by `supabase start`
tests/                   one *.test.ts per module, mirrors src/
```

## Conventions

- Env vars are read only in `src/services/supabase.ts` and the relay resolvers.
  A new setting goes there, then into `.env.example` as a **placeholder**, and
  into the README table when it affects deploy.
- Hosts and domains are never hardcoded — everything is env-driven so the same
  source builds for Cloudflare Pages, Vercel, and the GitHub Pages subpath.
  `vite.config.ts` owns the `BASE_URL` and `VITE_SITE_URL` behaviour.
- Code and comments in English. Comments explain *why*, and several carry a
  `Task NNN` reference — keep that style when extending the same area.
- Every view must survive empty state: a fresh vault has no expenses, budgets,
  or accounts.

## Don't

- **Never run destructive DB commands without explicit permission in the
  current message**: `db:reset`, `supabase stop` with volume deletion,
  `DROP TABLE`/`DROP DATABASE`, `TRUNCATE`, or any migration reset. The local
  Postgres can hold the developer's real encrypted finance data — indistinguishable
  from sample data. Offer a non-destructive path (new corrective migration,
  inspect `supabase migration list`, backup) first.
- Never edit migrations `0001`–`0007` in place; add a new numbered migration.
- Never commit secrets. `.env.local` and `supabase/.env` are gitignored; keys in
  `.env.example` stay placeholders.
- Don't touch `dist/`, `node_modules/`, or `*.tsbuildinfo` (build output).
- Admin privilege is deliberately bootstrapped out-of-band
  (`fixes/admin-bootstrap.sql`, `0005_local_admin_bootstrap.sql`) and
  self-promotion is RLS-blocked by design. Don't add an in-app path to mint
  admins.

## Docs

- `README.md` — deploy targets, env var table, migration how-to. Update it when
  env vars, build behaviour, or host config change.
- `PRODUCT_PLAN.md` — product scope and feature intent.
- `docs/superpowers/{plans,specs}` — design docs for larger changes.
- `.github/workflows/pages.yml` — the only CI job: typecheck + build + Pages deploy.
