---
'@_linked/server-utils': patch
---

Access rules (`withAccess`): a query must satisfy the rule of every store whose nodes it reads or links to. Some queries on the generic query plane that were let through are now refused (403, or 401 without a session). The inherited properties of a shape stay under that shape's own rule. Nothing changes for stores that share one rule, nor for queries backend code runs itself.

The query plane also refuses a query whose sort direction, limit, offset or operator is not a valid one (400), whoever sends it and whatever the rules say. Every query core writes itself passes.
