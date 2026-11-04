# Task 008 — content window for the selected CDS object

Date: 4 November 2026

## Request

Let the user see the content of a CDS view. Split the main area (currently the
full-width graph) so that one third of the space becomes a content window.
There, show the content of the object the user selects — if a CDS view or an
association is selected, show the CDS content stored in the local repository.

## Approach

- New backend endpoint `GET /api/source?name=<object>` serves one object's
  stored source from the local repository (`storage/sap/<system>/…`).
- New frontend `ContentPanel` on the right of the graph: the main area is
  split into graph (≈2/3) + content window (≈1/3).
- Selection wiring reuses the existing selection state:
  - a **view card** selects the node → its own source;
  - an **association chip** selects the association's target node → the
    target's source;
  - an **association edge** selects the edge → the edge target's source.

No graph layout, ELK configuration, or analysis behaviour is touched.
