# Managed recovery implementation plan
1. Test RPC contract and store behavior before production code. Separate mode descriptor from mutable ciphertext generation. 
2. Add migration with private owner/session checks, binding to vault generation, transactional enroll/disable, private key retrieval, public invoker wrappers. Restrict grants, guard legacy archive, add staging transaction test.
3. Add typed managed recovery client, in-memory key use, consent/revoke Settings UI, clear account-scoped legacy device handle on enrollment; explicit managed state and fail closed. Modify normal/recovery login, password change and manual lock.
4. Verify actual synthetic staging auth and key lifecycle, failure cases, full regression and build. No actual user opt-in made.
5. Deploy only proven code paths with isolated staging verification first; source exact allowlist, production migration and active web build. Add operational backup guidance and residual risks.
