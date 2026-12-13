# FreeLLMAPI as the deployed site's AI provider (omniflow-web)
Status: DITUNDA · Service: omniflow-web (deployed site) · Diperbarui: 2026-12-13 16:45

## Sedang dikerjakan
- App-level config on the deployed site: sign in (Supabase), open Settings → Provider FreeLLMAPI, Base URL `http://127.0.0.1:31415/v1`, Model `auto`, API key = unified `freellmapi-…` key, Save AI Model, then Test Connection.

## Status terakhir (apa yang sudah terbukti / sudah deploy)
- Transport fully verified from the deployed origin: CSP loopback allow (`public/_headers`, `vercel.json`), FreeLLMAPI CORS allowlist extended via `DASHBOARD_ORIGINS`, model `auto` returns HTTP 200 chat completion. Commits: `8672c38`, `ee262d8`, `7081e28` on main (deployed to https://omniflow-6ih.pages.dev).

## Keputusan penting
- FreeLLMAPI is local-only (desktop app on 127.0.0.1:31415); base URL must be loopback. Model default is `auto` (gateway auto-routing) because pinned model IDs are rate-limited (429 "key is paused", returns in ~22h). Verified working models right now: `auto`, `gpt-oss-20b`.
- CORS: FreeLLMAPI reads `DASHBOARD_ORIGINS` at launch (defaults only allow the Vite dev origins). Set via `launchctl setenv` + agent `~/Library/LaunchAgents/com.freellmapi.dashboard-origins.plist`.

## Langkah berikutnya
1. Sign in on https://omniflow-6ih.pages.dev (Supabase account).
2. Settings → Provider FreeLLMAPI; Base URL `http://127.0.0.1:31415/v1`; Model `auto`; API key = unified `freellmapi-…` key.
3. Save AI Model → Test Connection (expect "Connected").
4. Note: the unified key was printed in the session log; consider rotating it in FreeLLMAPI if that log is a concern.

## Jangan lakukan (jebakan yang sudah ditemukan)
- Don't use model IDs like `claude-sonnet-4-5` / `gpt-4o-mini` / `llama-3.3-70b` — they are not served or are rate-limited (429).
- Don't try to reach the gateway from a public HTTPS page without (a) the `_headers` loopback connect-src allowance and (b) `DASHBOARD_ORIGINS` containing the site origin.
