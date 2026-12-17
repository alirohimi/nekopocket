# StashAway monthly reconciliation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show why a portfolio balance moved between the opening and closing in its StashAway statement.
**Architecture:** Extend the existing verified parser and save boundary with typed cents; render a read-only report next to the selected account and in the existing preview. Use the existing vault and keep the valuation anchor independent of report backfill.
**Tech Stack:** React, TypeScript, Vitest, PDF extraction already in use.
**Spec:** docs/superpowers/specs/2026-12-17-stashaway-monthly-report.md

- [x] Add failing parser and math cases: exact recognized columns, missing report fields, negative movements, unexplained residual.
- [x] Implement integer-based reconciliation without attributing unobserved sources.
- [x] Add failing vault tests, then implement bounded account report history and safe backfill with no balance writes.
- [x] Add failing UI test before rendering report/selection and import confirmation.
- [x] Run focused TDD and the full local suite; exercise real synthetic PDFs through the mobile UI.
- [ ] Verify CI and production after release.
