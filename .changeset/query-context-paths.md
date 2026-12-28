---
'@_linked/server-utils': minor
---

The access rules cover paths of a query context, or of any node named by its id, of `@_linked/core` 5.5 (`^5.5.0`): `{"@id": "<iri>", "@path": "bestFriend.name"}`. The shape the node is read as decides, and so does every shape further on the path, wherever the path stands in the query. An inherited property stays under the rule of that shape, as on any other path.
