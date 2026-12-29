---
'@_linked/server-utils': major
---

**Breaking:** what a mutation reads must also satisfy the `read` rule of its store: the nodes in its condition (`.where(…)`, `deleteWhere`), and those its computed values are read from. It was checked against `write` alone. A store with `read: 'none'` and `write: 'session'` now refuses such mutations (403); one that only writes values, links or deletes by id is allowed as before. A `read` function is asked with the operation `select`.
