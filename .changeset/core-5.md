---
'@_linked/server-utils': major
---

Works with `@_linked/core` 5 (`^5.5.0`). Read core's changelog for 4.0.0 to 5.5.0 before you upgrade: queries, shape IRIs and transactions change there. Upgrade every `@_linked` package together, so an app holds one copy of core.

- **Literals of another datatype** keep it. `JSONWriter` writes a `TypedLiteral` as `{"@value", "@type"}`, and `Server.call`, `callCustomShapeMethod` and `initFrontend` read it back, as the value of the query extension that has the datatype when there is one. `JSONParser` does so with the new option `typedLiterals: true` only: the arguments of a call may hold a query, which stays plain JSON.
- **Breaking: the access rules are stricter.** A query must satisfy the rule of every store whose nodes it reads or links to, `Shape.match(…)` included; some queries that were let through are refused (403, or 401 without a session). The inherited properties of a shape stay under its own rule. A kind of pattern or expression this version does not know is refused too.
- **Breaking:** a query whose sort direction, limit, offset or operator is not a valid one is refused (400), whoever sends it.
- The rule asked is always that of the store core runs the query on, also for a shape that is only data (a shape of a catalog).
- **Breaking: with `rejectOnError`, a 200 whose body is empty or not JSON rejects** with a `ServerCallError`. It resolved `undefined`, so a lost answer passed for "nothing found" or "done". A 204 still resolves `undefined`.
- `ServerCallError` has the server's `code` and its own message as `detail`, when it sent them. With them, core's `isOutcomeUnknown(err)` tells a refusal from an answer that got lost.
- `Server.call(pkg, {method, retry: false})` sends the request once. By default it is sent up to 3 times on a failed connection, a 502, 503 or 504, which can run a write twice.
- For code that decides access itself: `collectQueryTargets` also returns `reachedShapes`, `propertyReads` and `unknownKinds`, and `deciderShapes` needs the first two.
