# OmniFlow First-Use UX Implementation Plan

**Goal** — Make the first expense or income entry easy to save and find, and explain what PDF import and temporary sessions do.

**Design** — The approved first release starts empty Home with Add expense and Import statement. Home shows spending and recent transactions after capture and displays financial cards when their inputs are present.

**Architecture** — Share one transaction form between the Home sheet and Expenses, including receipt prefill. Use existing vault mutations and PDF checkpoints.

**Constraints** — React, TypeScript, Vite, existing dependencies, client-side encryption, and local-only operation. Manual categorization, receipt parsing, PDF parsing, and the Home summary use on-device rules. Scope covers the first-use release.

- [x] Share the manual transaction form. Verify inline validation, expense and income labels, currency defaults, keyboard submit, optional details, and receipt prefill. Show both transaction types by default in History.
- [x] Connect Home to the transaction sheet and the PDF tab. Verify a fresh Home, the first save, recent income and spending, and the placement of existing financial cards after users supply data.
- [x] Use the same eligible PDF rows for the review count and the save command. Verify mixed directions, deselection, an all-incoming file, and restoring a pending import.
- [x] Describe the temporary session before users enter and show the session status in the shell.
- [x] Run the production build and full test suite. Walk through the first-use flows in mobile and desktop Chromium with synthetic data.

The build passed. The test suite passed 542 tests with the single known device-handle failure. Mobile and desktop Chromium checks passed with synthetic data and mocked receipt extraction.

## Navigation and portfolio follow-up

- [x] Use Home, Activity, Portfolio, and More as the four destinations. Link directly to transaction history and prefill Coach with a spending question without sending it.
- [x] Put Coach, Emergency fund, Savings goals, and Settings under More. Group model and vault details under Advanced settings.
- [x] Give Portfolio an account-first empty state, a distinct holding form opened from each account, and a picker for investment tools.
- [x] Verify mobile and desktop account creation, holding entry, advanced settings, and the Home shortcuts for transaction history, emergency funds, and savings goals.
