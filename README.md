# OmniFlow Web

Zero-cost personal-finance PWA: expense capture (manual / OCR / PDF statements),
budgets, cashflow forecast, investments, and an AI coach. Data is stored in an
AES-256-GCM encrypted vault scoped to the user — no plaintext ever reaches the
backend.

## Backend: local-first, cloud-configurable

The app talks to any **Supabase-compatible stack** (hosted Supabase,
`supabase start`, or a standalone Postgres + GoTrue + PostgREST). Everything is
switched by environment variables — no code changes:

| Variable | Purpose | Local default | Cloud |
|---|---|---|---|
| `VITE_SUPABASE_URL` | API base (auth + REST) | `http://127.0.0.1:54321` | your `https://xyz.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | public anon JWT | local `.env`-generated key | your project's anon key |
| `VITE_SUPABASE_REST_URL` | optional REST-only override | _(unset — same origin)_ | _(unset)_ |

Values are read from `.env.local` (gitignored). `supabase/local.env` is the
committed template for the local stack.

## Migrate data from your cloud project → local

Move accounts + encrypted vaults + admin/LLM rows from a hosted Supabase
project into the local stack. Copies `auth.users` (so passwords keep working),
`omniflow_vaults`, `omniflow_members`, `omniflow_admins`, `omniflow_llm_policy`,
`omniflow_llm_default`. Ciphertext only — no plaintext financial data moves.

```bash
npm run db:start                                        # local stack up
pip3 install "psycopg[binary]"                           # one-time dep
python3 tools/migrate_cloud_to_local.py --dry-run \
  "postgresql://postgres.<REF>:<DBPW>@db.<REF>.supabase.co:5432/postgres"
python3 tools/migrate_cloud_to_local.py \
  "postgresql://postgres.<REF>:<DBPW>@db.<REF>.supabase.co:5432/postgres"
```

`<REF>` is in your cloud project URL (`https://<REF>.supabase.co`); `<DBPW>` is
from project Settings → Database. User UUIDs are preserved, so every vault row
still resolves to the same person. Sign in locally with your cloud email +
password and your data is there.

## Quick start (local)

Prereqs: Docker runtime (Docker Desktop or colima) + Supabase CLI
(`brew install supabase colima docker docker-compose docker-buildx`).

```bash
npm install
colima start          # start the Docker VM (one-time)
npm run db:start      # = supabase start: applies all migrations, boots the stack
npm run dev           # Vite on :5173, talking to 127.0.0.1:54321
```

First run opens `http://localhost:5173` — sign up any email (confirmations are
disabled locally), sign in, and data persists across reloads in local Postgres.

Useful:

```bash
npm run db:stop       # tear the stack down (data survives in docker volumes)
npm run db:reset      # stop + start; re-applies migrations
```

## Migration to cloud

1. Create a hosted Supabase project.
2. Point `.env.local` at it:

   ```
   VITE_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
   VITE_SUPABASE_ANON_KEY=<anon key from project settings>
   ```

3. Run `supabase/migrations/0001`–`0004` in the project's SQL editor
   (or `supabase db push` from the CLI if you link the project).
4. Set the same two values as CI secrets in
   `.github/workflows/pages.yml` (GitHub → Settings → Secrets) — the Pages
   deploy then builds with cloud backend baked in; local stays local.

Optional knobs (usually leave unset):

- `VITE_SUPABASE_REST_URL` — when auth and PostgREST live on different
  origins.
- `VITE_OWNIFLOW_TABLES` — JSON override of table names
  (`{"vaults":"x_vaults",...}`).

## Admin panel

0002's admin policy only lets an *existing* admin create admins, and the
registry starts empty — so the very first admin must be bootstrapped
out-of-band (self-promotion is RLS-blocked by design).

On a fresh local stack:

1. Sign up any account in the app (confirmations are off locally, so you're
   in immediately).
2. Insert the admin row via the service role, which bypasses RLS:

   ```bash
   SERVICE_KEY=$(grep '^SUPABASE_SERVICE_ROLE_KEY=' supabase/.env | cut -d= -f2-)
   # user_id = that account's auth.users.id:
   docker exec -i supabase-db_<pid> psql -U postgres \
     -c "insert into omniflow_admins (user_id, created_by) select u.id, u.id from auth.users u where lower(u.email) = 'you@x.com' on conflict (user_id) do nothing;"
   ```

   or use the helper: `supabase/functions/admin-bootstrap/index.ts`
   (service-role-gated; see its header for the curl).

Migration 0005 bootstraps `ichsanalir@gmail.com` as the default owner —
edit it and `npm run db:reset` if your local owner email differs.

## FreeLLMAPI provider (local desktop app)

The **FreeLLMAPI** provider talks to a locally installed FreeLLMAPI desktop
app over loopback: Base URL `http://127.0.0.1:31415/v1`, unified key
(`freellmapi-…`), and a model the gateway actually serves (its `/v1/models`
lists them). The gateway is OpenAI-compatible, so the standard
`/v1/chat/completions` path is used.

Two things must hold for requests from the **deployed** site to succeed:

1. **CSP** — `public/_headers` allows loopback HTTP in `connect-src`
   (`http://127.0.0.1:* http://localhost:* http://[::1]:*`). Without it the
   browser refuses the fetch before it leaves the page and the UI shows an
   opaque "Load failed".
2. **CORS allowlist** — the desktop app only sends `Access-Control-Allow-Origin`
   for allowed origins (defaults: `http://localhost:5173`, `http://127.0.0.1:5173`).
   Launch it with the site origin allowed:
   `DASHBOARD_ORIGINS=https://omniflow-6ih.pages.dev` (or any list, comma
   separated). This must survive relaunches; the repo provides a
   `launchctl` agent recipe (`~/Library/LaunchAgents/com.freellmapi.dashboard-origins.plist`
   or run `launchctl setenv DASHBOARD_ORIGINS …` manually).

The model presets in Settings → FreeLLMAPI list models verified against a
local gateway; any other model ID is accepted as free text (pick from
`http://127.0.0.1:31415/v1/models` or the gateway UI).

## Tests

`npm test`. Note: the suite's 21 failing tests are **pre-existing at HEAD**
(localStorage-gated store tests under vitest); they fail identically with or
without these changes — verify against a clean checkout if in doubt.

## Layout

```
src/services/supabase.ts   backend client + env config (the single switch)
src/services/cloudVault.ts encrypted vault row persistence + keepalive flush
src/services/admin.ts      admin / member directory / LLM-policy rows
supabase/config.toml       local stack config (CORS, auth, ports)
supabase/migrations/       0001–0005, applied automatically on start
```

## Production deploy (custom root domain)

The default deploy targets are **Cloudflare Pages** and **Vercel** on a custom
root domain — the app lives at the domain root `/`, not at a `/omniflow-web/`
subpath. The Vite base is env-driven (`vite.config.ts` reads `process.env.BASE_URL || '/'`),
so root-domain builds need **no `BASE_URL`** and no source changes. All 8 build-time
env vars are documented in `.env.example` — **placeholders only, never commit real keys**.

### Build-time env vars (all optional)

| Var | Purpose | Local default when unset |
|-----|---------|--------------------------|
| `VITE_SUPABASE_URL` | Supabase project origin (cloud sync + derived relay base) | app runs local-only |
| `VITE_SUPABASE_ANON_KEY` | Supabase anon (public) key for REST/Realtime | cloud sync off |
| `VITE_SUPABASE_REST_URL` | optional override when auth + PostgREST live on different origins | derived from `VITE_SUPABASE_URL` |
| `VITE_YAHOO_RELAY_URL` | CORS-open Yahoo quote relay | derived from `VITE_SUPABASE_URL` |
| `VITE_ADACODE_RELAY_URL` | CORS-open LLM relay for the adacode BYOK provider (priority: `public/adacode-relay.json` > this var > in-source default) | in-source default relay |
| `VITE_OWNIFLOW_VAULT_TABLE` | vault table name | `omniflow_vaults` |
| `VITE_OWNIFLOW_TABLES` | optional JSON table-name overrides | all defaults |
| `VITE_SITE_URL` | canonical origin for `<link rel="canonical">`, `og:url`/`og:image`, `twitter:image` and `sitemap.xml` (injected at build time by `siteMetaPlugin` in `vite.config.ts`) | URL-dependent tags omitted; `robots.txt`/`sitemap.xml` degrade to `https://omniflow.example` |

### Cloudflare Pages (default target)

Dashboard: Pages → Create → Project (Git connect to `alirohimi/omniflow-web`):

- **Build command:** `npm run build`
- **Output directory:** `dist`
- **Environment variables** (project Settings → Environment variables, Production scope): the 8 `VITE_` names above with real values (e.g. `VITE_SITE_URL=https://app.omniflow.com`).
- **Do NOT set `BASE_URL`** (or set it empty) → vite base `/` (root domain).

`public/_redirects` (SPA catch-all `/* /index.html 200`) and `public/_headers`
(CSP, `X-Frame-Options: DENY`, nosniff, Referrer-Policy, immutable `/assets/*`,
no-cache `/sw.js` + `/index.html`) ship in `dist/` and are applied by CF Pages.
Custom domain: Pages → Custom domains → add your domain (Pages supplies the DNS target).
Post-deploy: unknown paths return 200 (SPA shell); `/sw.js` and `/index.html`
return `Cache-Control: no-cache…`.

### Vercel (alternative target)

Dashboard: Import Git → framework preset **Vite**:

- **Build command:** `npm run build`
- **Output directory:** `dist`
- **Environment variables** (Project Settings → Environment Variables, Production + Preview): the same 8 `VITE_` names with real values.
- `vercel.json` (repo root) is auto-detected: SPA catch-all rewrite to
  `/index.html` + the same security-header set as `public/_headers`.
  Do **not** set `BASE_URL`. Custom domain: Project → Settings → Domains.

### File ownership per host

- `public/_redirects` and `public/_headers` are **Cloudflare Pages-specific** (inert static files on Vercel/GH Pages).
- `vercel.json` is **Vercel-specific** (lives at repo root, never copied into `dist/`).
- `robots.txt`, `sitemap.xml`, `404.html`, `favicon.ico` are shared — in `public/`,
  so they land in `dist/` on every host. `404.html` is the custom dark page for
  hosts that produce a true 404 (GitHub Pages, direct `/404` file requests).

### GitHub Pages subpath fallback (legacy, not the default)

If the GitHub Pages project target is still needed, `.github/workflows/pages.yml`
keeps `PAGES_BASE: /omniflow-web/` — it builds with `BASE_URL=/omniflow-web/`
so assets resolve under the project subpath. The SW (relative cache keys via
`self.location`), manifest (`start_url "./"` / `scope "./"`), and the relay fetch
(`${BASE_URL}adacode-relay.json`) are all subpath-safe by construction. Delete
`PAGES_BASE` (and the `BASE_URL` wiring in the "Typecheck + build" step) when
the Pages target is retired.

