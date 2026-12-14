# FreeLLMAPI as the deployed site's AI provider (omniflow-web)
Status: DITUNDA (dibatalkan) · Service: omniflow-web (deployed site) · Diperbarui: 2026-12-14 20:50

## Sedang dikerjakan
- Tidak ada. Owner meminta provider **FreeLLMAPI dihapus** dari Settings →
  Platform AI Provider, jadi konfigurasi app-level di deployed site batal.

## Status terakhir (apa yang sudah terbukti / sudah deploy)
- Transport pernah terverifikasi dari origin deployed (commit `8672c38`,
  `ee262d8`, `7081e28`; dirinci di CHANGELOG_FIXES.md).
- Penghapusan provider (menu, field Base URL, preset, tipe `LLMProvider`,
  cabang transport, dan fallback `FREEllmapi_FALLBACK`): `npm run build` lulus,
  `npm test` = baseline (1 gagal `store-extended.test.ts` localStorage, 482
  lulus). **Belum di-commit / belum deploy** saat handoff ini diperbarui.

## Keputusan penting
- Landing harian kembali ke platform default terprogram (`TESTING_PHASE_FALLBACK`
  → adacode relay) saat row admin 'none'.
- Row DB lama yang masih menyimpan provider `freellmapi` (migration 0008 tidak
  diubah) diperlakukan sebagai "unset" di client (`RETIRED_PROVIDERS` di
  `src/ai/resolveLlm.ts`, `sanitizeProvider` di `SettingsView.tsx`) — tidak
  crash, tidak muncul sebagai pilihan.
- Migrasi 0008 dan izin CSP loopback dibiarkan apa adanya (aditif, tak dipakai).

## Langkah berikutnya
1. Commit + push perubahan penghapusan provider, lalu deploy seperti biasa.
2. Setelah deploy terverifikasi, hapus file handoff ini (pekerjaan selesai).

## Jangan lakukan (jebakan yang sudah ditemukan)
- Jangan daftarkan ulang `freellmapi` di tipe/menu tanpa menghapus guard legacy.
- Jangan memakai model ID terpaku di gateway lama (`gpt-4o-mini`, `claude-sonnet-4-5`)
  — 429/not served.
