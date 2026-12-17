# Recovery vault warning and safe exit

The reset page must explain before saving that a different password can restore login without restoring the old encrypted vault. Require explicit acknowledgment. Provide a non-destructive cancel before the reset and a non-destructive sign-out after it. End only the recovery session, not sessions on other devices, and clear the tab's recovery flag.

1. Drive the recovery screen with a mounted component and mock auth/storage; prove submitting without consent never calls password update, and the locked vault exit never calls erase or create.
2. Add the warning, consent and exits with no change to vault storage, encryption, or existing separate destructive confirmations. Verify auth sign-out scope and recovery marker clearing.
3. Run regression, build and mobile browser checks. In the live app use two new approved test identities only; verify delivered links, account-specific dummy vaults, and no unintended data deletion. Numeric OTP is separate from confirmation and recovery links.
