---
'@_linked/server-utils': patch
---

The access rules of the generic query plane are checked with the shapes of the query's own shape catalog.

- `collectQueryTargets` reads the shapes of the active shape catalog. It kept one index of property shapes for the whole process, so in a server that serves several shape catalogs, a query could be checked with the shapes of a catalog read before it.
- `checkQueryAccess` collects what a query touches in the catalog the query was lowered in. A shape only that catalog has was not given to the store's rule, and a query that reaches it through a property was admitted.
- `checkQueryAccess` refuses a query with a property that no shape in reach has (403, or 401 without a session): such an id runs as a plain predicate, and nothing says which shapes it touches. `collectQueryTargets` returns these as `unknownProperties`, for a caller that decides access itself.
