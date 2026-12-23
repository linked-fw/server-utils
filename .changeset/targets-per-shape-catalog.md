---
'@_linked/server-utils': patch
---

`collectQueryTargets` reads the shapes of the active shape catalog. It kept one index of property shapes for the whole process, so in a server that serves several shape catalogs, a query could be checked with the shapes of a catalog read before it.
