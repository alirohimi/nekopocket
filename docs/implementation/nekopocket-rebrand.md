# NekoPocket rollout
1. Change visible names, search metadata and PWA assets on the validated main baseline. Keep vault database, auth keys, encrypted data format, storage keys, old domain, and routing stable.
2. Verify branding and assets at root and the legacy GitHub Pages base. Run unit tests and build.
3. Use a separate free Cloudflare Pages project for the candidate public hostname without changing the old project. Set environment from approved configuration; don't put secrets in a build or copy application data.
4. Verify sign-in, reset redirect and a synthetic synced vault on the new origin. Keep the old origin available, including for users who only have local data. Do not redirect until migration is proven and authorized.
