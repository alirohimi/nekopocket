# Public monthly report demo Implementation Plan

> **For agentic workers:** use superpowers:executing-plans inline and test behavior before publication.

**Goal:** Let a prospective user explore the same monthly reconciliation UI without an account, uploads, or changes to a real portfolio.
**Design:** A separate statically built page at report-demo/, linked from both entry gates. It mounts only the shared report view and two synthetic monthly records, not the application auth, market, or vault providers. October reconciles to zero; November includes an explicitly unexplained MYR 25 difference. No storage, analytics, uploads, API calls or payments are needed for the sample.
**Verification:** Test fixture arithmetic, accessibility and entry links; check root and project-subpath production bundles; exercise switching months on phone and desktop, and verify the public route serves the demo independently of the app.
