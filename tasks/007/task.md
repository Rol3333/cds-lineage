# Task 007 — standalone CDS parser CLI

Date: 3 November 2026

## Request

Build a small command-line parser using the `@abapify/acds` library (already
installed for the CDS visualiser project) that takes CDS as a parameter and
returns the parsed JSON. Place it in the root of `cds-lineage`.

## Constraints

- Reuse the existing `@abapify/acds` dependency — no new packages.
- Live outside `packages/*`: the tool is a developer utility at the repo root,
  independent of the backend/frontend workspaces.
- Output JSON on stdout; keep stderr only for warnings/usage so the JSON
  stream stays clean.
