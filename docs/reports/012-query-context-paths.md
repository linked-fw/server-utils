---
summary: >
  The access rules read core's new step to a node named by its id (a filled-in query context): the
  shape that node is read as decides, as on an ordinary path. The special case for one property of a
  context is gone.
---

# 012 — Paths of a query context in the access rules

Part 1 of core's plan 130, on top of report 011.

## PR

**Title:** Access rules for paths of a query context

- `@_linked/core` is `^5.5.0`, the release with wire version 1.12.
- A path that starts at a node named by its id is judged by the shape it is read as and by every shape after it.
- `context_property_expr` is gone from core, and from here.

## Decisions

1. **The step is judged by its made-up property id**, as that of `match`. Core makes the type it asks
   of the node from that same id, so what is checked is what runs. The id always names the shape, so
   there is no case without one any more. A `shape` beside it is read too, as everywhere.
2. **The node is known as the stated shape.** An inherited property such as `name` is then under the
   rule of that shape and not of the one that declares it. That is safe only because the store gives
   no value of a node that is no instance of the stated shape; the server tests that over HTTP.
3. **Core's routing is asked through its public methods** (`getDatasetForShape`,
   `getDatasetForRecordClass`), which this release of core adds.
4. **The made-up id is among the `propertyShapes`** an access function sees, as that of `match` is.
5. **Includes the `read` rule for what a mutation reads** (approved by the owner; its changeset is
   `mutation-reads`). A path of a known node in a condition or a computed value of a mutation is such a read.

## Verification

Run against `@_linked/core` 5.5.0 from npm, installed with `npm ci`.

- `npm run build`: `✔ Build successful with warnings` (`react-dom` is no dependency, as before).
- `npm test`: jest 74 passed; node 375 passed, 0 failed (before: 74 and 346).
