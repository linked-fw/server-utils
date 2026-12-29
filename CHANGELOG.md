# @\_linked/server-utils

## 3.0.0

### Major Changes

- [#143](https://github.com/linked-fw/server-utils/pull/143) [`c1d559c`](https://github.com/linked-fw/server-utils/commit/c1d559c889e5ac81f9edaee323b50a16c2c3bb0d) Thanks [@flyon](https://github.com/flyon)! - Works with `@_linked/core` 5 (`^5.5.0`). Read core's changelog for 4.0.0 to 5.5.0 before you upgrade: queries, shape IRIs and transactions change there. Upgrade every `@_linked` package together, so an app holds one copy of core.
  
  - **Literals of another datatype** keep it. `JSONWriter` writes a `TypedLiteral` as `{"@value", "@type"}`, and `Server.call`, `callCustomShapeMethod` and `initFrontend` read it back, as the value of the query extension that has the datatype when there is one. `JSONParser` does so with the new option `typedLiterals: true` only: the arguments of a call may hold a query, which stays plain JSON.
  - **Breaking: the access rules are stricter.** A query must satisfy the rule of every store whose nodes it reads or links to, `Shape.match(…)` included; some queries that were let through are refused (403, or 401 without a session). The inherited properties of a shape stay under its own rule. A kind of pattern or expression this version does not know is refused too.
  - **Breaking:** a query whose sort direction, limit, offset or operator is not a valid one is refused (400), whoever sends it.
  - The rule asked is always that of the store core runs the query on, also for a shape that is only data (a shape of a catalog).
  - **Breaking: with `rejectOnError`, a 200 whose body is empty or not JSON rejects** with a `ServerCallError`. It resolved `undefined`, so a lost answer passed for "nothing found" or "done". A 204 still resolves `undefined`.
  - `ServerCallError` has the server's `code` and its own message as `detail`, when it sent them. With them, core's `isOutcomeUnknown(err)` tells a refusal from an answer that got lost.
  - `Server.call(pkg, {method, retry: false})` sends the request once. By default it is sent up to 3 times on a failed connection, a 502, 503 or 504, which can run a write twice.
  - For code that decides access itself: `collectQueryTargets` also returns `reachedShapes`, `propertyReads` and `unknownKinds`, and `deciderShapes` needs the first two.

- [#143](https://github.com/linked-fw/server-utils/pull/143) [`c1d559c`](https://github.com/linked-fw/server-utils/commit/c1d559c889e5ac81f9edaee323b50a16c2c3bb0d) Thanks [@flyon](https://github.com/flyon)! - **Breaking:** what a mutation reads must also satisfy the `read` rule of its store: the nodes in its condition (`.where(…)`, `deleteWhere`), and those its computed values are read from. It was checked against `write` alone. A store with `read: 'none'` and `write: 'session'` now refuses such mutations (403); one that only writes values, links or deletes by id is allowed as before. A `read` function is asked with the operation `select`.

### Minor Changes

- [#143](https://github.com/linked-fw/server-utils/pull/143) [`c1d559c`](https://github.com/linked-fw/server-utils/commit/c1d559c889e5ac81f9edaee323b50a16c2c3bb0d) Thanks [@flyon](https://github.com/flyon)! - The access rules cover paths of a query context, or of any node named by its id, of `@_linked/core` 5.5 (`^5.5.0`): `{"@id": "<iri>", "@path": "bestFriend.name"}`. The shape the node is read as decides, and so does every shape further on the path, wherever the path stands in the query. An inherited property stays under the rule of that shape, as on any other path.

### Patch Changes

- [#143](https://github.com/linked-fw/server-utils/pull/143) [`c1d559c`](https://github.com/linked-fw/server-utils/commit/c1d559c889e5ac81f9edaee323b50a16c2c3bb0d) Thanks [@flyon](https://github.com/flyon)! - The access rules of the generic query plane are checked with the shapes of the query's own shape catalog.
  
  - `collectQueryTargets` reads the shapes of the active shape catalog. It kept one index of property shapes for the whole process, so in a server that serves several shape catalogs, a query could be checked with the shapes of a catalog read before it.
  - `checkQueryAccess` collects what a query touches in the catalog the query was lowered in. A shape only that catalog has was not given to the store's rule, and a query that reaches it through a property was admitted.
  - `checkQueryAccess` refuses a query with a property that no shape in reach has (403, or 401 without a session): such an id runs as a plain predicate, and nothing says which shapes it touches. `collectQueryTargets` returns these as `unknownProperties`, for a caller that decides access itself.

## 2.1.2

### Patch Changes

- [#141](https://github.com/linked-fw/server-utils/pull/141) [`ab885dc`](https://github.com/linked-fw/server-utils/commit/ab885dc43c1dcc3ab6c17134e94ee9a6dc81c5cb) Thanks [@flyon](https://github.com/flyon)! - Access rules (`withAccess`): a query must satisfy the rule of every store whose nodes it reads or links to. Some queries on the generic query plane that were let through are now refused (403, or 401 without a session). The inherited properties of a shape stay under that shape's own rule. Nothing changes for stores that share one rule, nor for queries backend code runs itself.
  
  The query plane also refuses a query whose sort direction, limit, offset or operator is not a valid one (400), whoever sends it and whatever the rules say. Every query core writes itself passes.

## 2.1.1

### Patch Changes

- [#133](https://github.com/linked-fw/server-utils/pull/133) [`b9f2da6`](https://github.com/linked-fw/server-utils/commit/b9f2da6d2e9f11a4ab8496fdbe17f671f1cb7a79) Thanks [@abdipramana](https://github.com/abdipramana)! - Parse `Server.call`, `callCustomShapeMethod` and `initFrontend` payloads with
  `JSONParser`, so values the server writes with `JSONWriter` arrive typed:
  `Date`s, shapes and collections instead of `{__dt}`, `{__s}` and `{__type}`
  objects.

## 2.1.0

### Minor Changes

- [#135](https://github.com/linked-fw/server-utils/pull/135) [`91cd814`](https://github.com/linked-fw/server-utils/commit/91cd814874320059de57314d0adb696847794262) Thanks [@carlenmy](https://github.com/carlenmy)! - An auth handler can now keep a request from going out as another user. Before each request goes
  out (after `beforeRequest`, and before a 401 is sent again, including the automatic resend when the
  headers changed in flight) server-utils asks the new optional `allowHeaders(url, call)` hook. Unless
  it answers `true` the request is not sent and the caller gets a 401 (`Session changed`, no
  unauthenticated action); an approved request is built from the approved headers. Every hook also
  gets a per-call context object `call` as its last argument, where the handler records the session
  the call was made in. Handlers without `allowHeaders` behave as before.

## 2.0.0

### Major Changes

- [#127](https://github.com/linked-fw/server-utils/pull/127) [`b08c6e6`](https://github.com/linked-fw/server-utils/commit/b08c6e6ce7694a73b7da981cd03077deb5dfb3bd) Thanks [@flyon](https://github.com/flyon)! - The ontology is registered by `src/ontologies/index.ts` (core's `registerOntologies`), which the package entry imports; the package registers no prefix (an app's prefix map, `linked.app.json`, holds the prefixes; the ontology's data suggests one). `src/package.ts` exports `registerOntologies` instead of `linkedOntology`. Requires the `@_linked/core` major with `registerOntologies`. Removed: `ontologies/server-utils.register`, `ontologies/lincd-server-utils.register`, the `dataFiles` and `loadData` exports of `ontologies/server-utils`, and the `server-utils` and deprecated `lincd-server-utils` prefixes (`server-utils` is not a valid prefix in an app map; the builder maps the namespace to `server_utils`).
  
  `AppRoot` no longer adds the `APP_PREFIX` → `DATA_ROOT` prefix when imported: the app's prefix map (`linked.app.json`) is the one map, and an import-time addition could override one of its prefixes. An app that uses its data-root prefix lists it in its `linked.app.json`.

### Patch Changes

- [#127](https://github.com/linked-fw/server-utils/pull/127) [`66071f2`](https://github.com/linked-fw/server-utils/commit/66071f2f580d506f065612f79aa0ff689fb6a5d9) Thanks [@flyon](https://github.com/flyon)! - Comments and docs describe the host app generically.

- [#127](https://github.com/linked-fw/server-utils/pull/127) [`cbe25c4`](https://github.com/linked-fw/server-utils/commit/cbe25c42b30863427876699ff14abeb564225e8e) Thanks [@flyon](https://github.com/flyon)! - The first-party namespace rule in the ontology's comment reads `https://linked.cm/ont/{name}/`, `{name}` being the ontology's name.

- [#127](https://github.com/linked-fw/server-utils/pull/127) [`098a07e`](https://github.com/linked-fw/server-utils/commit/098a07ecfb0625de5977de2dca24dcab88d7aa63) Thanks [@flyon](https://github.com/flyon)! - The ontology is declared in `package.json` `"linkedOntologies"` and its data states its suggested prefix and namespace (`vann:preferredNamespacePrefix`, `vann:preferredNamespaceUri`); the module stays hand-written (`"generated": false`). No import path or export changes.

## 1.17.0

### Minor Changes

- [#116](https://github.com/linked-fw/server-utils/pull/116) [`6a84b96`](https://github.com/linked-fw/server-utils/commit/6a84b96ecc94ac930bf23f854a093e15d9032ebd) Thanks [@flyon](https://github.com/flyon)! - `declareInternal(cls, methods, {overridesCallable: true})` and `@internal({overridesCallable: true})` close a method that is declared callable on purpose, without the "declared both callable and internal" warning. A conflict without the option still warns, and the warning now names the option.

### Patch Changes

- [#116](https://github.com/linked-fw/server-utils/pull/116) [`a358a69`](https://github.com/linked-fw/server-utils/commit/a358a69b5432571eb3cd09552b4793284c42e3c7) Thanks [@flyon](https://github.com/flyon)! - `Html` escapes `<`, `>`, `&`, U+2028 and U+2029 in the JSON it writes into the `request-json` and `request-ld` scripts (new `escapeJsonForScript` in `utils/HtmlAssets`), so a `</script>` in `frontendData` can no longer end the element. The client reads the same value back.

- [#116](https://github.com/linked-fw/server-utils/pull/116) [`d6296f2`](https://github.com/linked-fw/server-utils/commit/d6296f2ed21791e3e02294aee450adcb5edecf38) Thanks [@flyon](https://github.com/flyon)! - `Html` also escapes the JSON in its inline `window.__PRELOAD_ROUTES__` and `assetManifest` scripts.

- [#116](https://github.com/linked-fw/server-utils/pull/116) [`4afe5ba`](https://github.com/linked-fw/server-utils/commit/4afe5bac9caf7bb500a13c8bb55760b4f32b8133) Thanks [@flyon](https://github.com/flyon)! - The jest unit suites run again: a package-local transform loads this package's Babel 8 core instead of whichever `babel-jest` finds. Test setup only; no runtime change.

- [#116](https://github.com/linked-fw/server-utils/pull/116) [`67d6333`](https://github.com/linked-fw/server-utils/commit/67d63339eec92dd25a0b53581fdd3d8703714798) Thanks [@flyon](https://github.com/flyon)! - `package.json` says what this package is in `"linked": {"kind": "library"}` instead of `"linkedPackage": true`, which the CLI and server no longer read.

## 1.16.2

### Patch Changes

- [#112](https://github.com/linked-fw/server-utils/pull/112) [`e5785d3`](https://github.com/linked-fw/server-utils/commit/e5785d37d5c30800f0e434f485469935cbc78e6d) Thanks [@flyon](https://github.com/flyon)! - License: MIT (data under its original license)

## 1.16.1

### Patch Changes

- [#110](https://github.com/linked-fw/server-utils/pull/110) [`c3969c9`](https://github.com/linked-fw/server-utils/commit/c3969c9edd671e4efa9a1049b060bfc8cadcb589) Thanks [@flyon](https://github.com/flyon)! - Ships `lib/esm/data/shapes.ttl`; core range raised to `^2.39.1`.

## 1.16.0

### Minor Changes

- [#108](https://github.com/linked-fw/server-utils/pull/108) [`e620452`](https://github.com/linked-fw/server-utils/commit/e6204521a4cdd245b9c8447a19c087e46b12350b) Thanks [@flyon](https://github.com/flyon)! - `QueryAccess` decides graph queries on the generic query plane. `QueryOperation` gains `'graph'`
  (kinds `graph_create`, `graph_replace`, `graph_patch`, `graph_drop`), and `withAccess` takes a
  third rule, `graph: 'none' | (ctx) => boolean`, whose context carries the caller (`request`,
  `linkedAuth`), `graph`, `kind`, `recordClass`, `query`, `ir` and `store`. A graph query maps to the
  store `LinkedStorage.graphQuery` routes its record class to (`storeForGraphQuery`). New exports:
  `GraphQueryKind`, `GraphAccessContext`, `GraphAccessFunction`, `GraphAccessRule`,
  `storeForGraphQuery`.
  
  Breaking changes:
  
  - A store without a `graph` rule refuses graph queries (403); there is no `'session'` default,
    and `withAccess` throws a `TypeError` for `graph: 'session'`.
  - `QueryOperation` includes `'graph'`: code that maps every operation exhaustively must handle it.
    `QueryAccessContext.operation` (read and write rules) stays without it.
  - A graph kind sent to any other operation, and a shape query sent as `'graph'`, is refused (400).

## 1.15.0

### Minor Changes

- [#106](https://github.com/linked-fw/server-utils/pull/106) [`636f28a`](https://github.com/linked-fw/server-utils/commit/636f28a31fee9985f892380b9a49d32ebc77ecbf) Thanks [@flyon](https://github.com/flyon)! - Bulk mutations on the generic query plane (`deleteAll`, `deleteWhere`, `update().forAll()` and `update().where()`) are authorized over every sub-shape they reach. They change every instance of the root shape's class and of its subclasses, so the access check now maps them to the root shape plus every registered shape whose target class is in `subClassesOf(root class)` (from `@_linked/core/ontology/classHierarchy`), and the rule of each of those stores must allow the mutation; a function rule sees the sub-shapes in `ctx.shapes`. A bulk mutation whose root and sub-shapes route to more than one store is refused with `ServerCallError(409, 'bulk-mutation-spans-stores: …')` instead of being applied to one store only. Shapes and stores are now resolved in the query's shape catalog, as `LinkedStorage` routes the query, for every generic-plane query: a query lowered in a catalog is judged by the rule of the store it actually runs on (a shape IRI pinned globally but resolved in a catalog now maps to the store the catalog routes it to, usually the default dataset). Needs a `@_linked/core` that exports `@_linked/core/ontology/classHierarchy`.

- [#106](https://github.com/linked-fw/server-utils/pull/106) [`13cd314`](https://github.com/linked-fw/server-utils/commit/13cd314145cdb9a32924e338b9104858d2b8b4a2) Thanks [@flyon](https://github.com/flyon)! - Ontology data: labels, descriptions and types for every term.
  
  - `src/data/server-utils.ttl` gains the ontology node (`dcterms:title`, `dcterms:description`,
    `owl:versionInfo`) and is written in the deterministic Turtle form.
  - `server-utils:Lincd_API_Client` is typed `owl:Class` (was `rdfs:Class`), with an English label
    ("Linked API client", was "LINCD API Client") and comment; `rdfs:isDefinedBy` stays.

- [#106](https://github.com/linked-fw/server-utils/pull/106) [`8b70fe3`](https://github.com/linked-fw/server-utils/commit/8b70fe303bc52a32a6fe622d2107b10e80f35ed5) Thanks [@flyon](https://github.com/flyon)! - The ontology data ships as Turtle.
  
  - `src/data/server-utils.json` is replaced by `src/data/server-utils.ttl` (the same 4 triples on
    `server-utils:Lincd_API_Client`: type, label, comment, `rdfs:isDefinedBy`), copied into
    `lib/esm/data/` by the build. The module exports `dataFiles`.
  - **Breaking:** `loadData()` now resolves to the Turtle text (`string[]`, read through
    `@_linked/core/ontology/loadOntologyFiles`, server only) instead of the JSON-LD document, and
    `data/server-utils.json` is no longer in `lib/esm/`.

## 1.14.1

### Patch Changes

- [#103](https://github.com/linked-fw/server-utils/pull/103) [`d65dd1c`](https://github.com/linked-fw/server-utils/commit/d65dd1c922da37bd5ab55056cfc5988c163c04b8) Thanks [@flyon](https://github.com/flyon)! - `JSONWriter` and `LincdServerProxy` recognise a `Shape`, `ShapeSet` or `CoreSet` (and a `Shape` class) made by another installed copy of `@_linked/core`: the checks use `isLinkedInstance` instead of `instanceof`. Requires `@_linked/core` `^2.36.2`.

## 1.14.0

### Minor Changes

- [#101](https://github.com/linked-fw/server-utils/pull/101) [`b7b0beb`](https://github.com/linked-fw/server-utils/commit/b7b0bebf362d582c0d79b03745273080009af75f) Thanks [@flyon](https://github.com/flyon)! - `@callable('signed-in')` (and `declareCallable(Cls, {method: 'signed-in'})`) is the level for a method that needs a session. `'user'` stays accepted as a deprecated alias and is treated exactly like `'signed-in'`; `getOwnCallableLevel` reports the level as declared. New `requiresSession(level)` answers whether a level needs a session, for either spelling.

## 1.13.0

### Minor Changes

- [#98](https://github.com/linked-fw/server-utils/pull/98) [`53959fd`](https://github.com/linked-fw/server-utils/commit/53959fd02ca26b0aa5bf63b9fe8c4b81654315f0) Thanks [@flyon](https://github.com/flyon)! - State callers set is shared by every copy of this package in a runtime: `Server`'s proxy and local server, `LincdServerProxy`'s default headers, auth handler and action handlers, `LinkedEmail`'s provider, the live-update log and batch, and request data now live on `globalThis` (core's `sharedState`). `ServerCallError` is branded, so `isLinkedError(err, ServerCallError)` and `ServerCallError.is` match one thrown by another copy. Requires `@_linked/core` 2.36.0.

## 1.12.3

### Patch Changes

- [#93](https://github.com/linked-fw/server-utils/pull/93) [`39ec6a0`](https://github.com/linked-fw/server-utils/commit/39ec6a0e43aa9c631100ffc9987efd142f397ffb) Thanks [@flyon](https://github.com/flyon)! - Removes the unused `@capacitor/core` dependency: nothing in this package imports it, so consumers no longer install Capacitor 5 alongside their own copy.
  
  The `build` script is now `linked build`, the same build CI and the release workflow already run, so a local build produces the published `lib/` (compiled output, copied `src` assets and rewritten ESM import specifiers). The `build-esm` and `copy-to-lib` scripts and the `rimraf`/`copyfiles` dev dependencies are removed.

## 1.12.2

### Patch Changes

- [#91](https://github.com/linked-fw/server-utils/pull/91) [`0d526a1`](https://github.com/linked-fw/server-utils/commit/0d526a14e34f098d8c26ce2bd289721541f6d4b1) Thanks [@flyon](https://github.com/flyon)! - Declares its React peer; accepts React 18 or 19. The components import `react`, which is now a `peerDependencies` entry (`^18.2.0 || ^19.0.0`) so the consumer's single React copy is used.

## 1.12.1

### Patch Changes

- [#89](https://github.com/linked-fw/server-utils/pull/89) [`c8b0841`](https://github.com/linked-fw/server-utils/commit/c8b0841dfda6d6d865f651caa7c9aa7e8e254d67) Thanks [@flyon](https://github.com/flyon)! - Publish only the files consumers need; the tarball no longer includes `.changeset/`, `.gitattributes`, `.github/`, `docs/`, `jest.config.cjs`, `renovate.json` or tsconfig files.

## 1.12.0

### Minor Changes

- [#86](https://github.com/linked-fw/server-utils/pull/86) [`bf5bf9c`](https://github.com/linked-fw/server-utils/commit/bf5bf9c4784b14e36117359d1f155179918a704c) Thanks [@flyon](https://github.com/flyon)! - Remove the `ShapeDetails` and `PropertyDetails` types and the in-memory shape index (`@_linked/server-utils/utils/ShapeIndex`: `shapeIndex`, `getShapeIndex`, `getShapeFromIndex`).
  
  This release removes public API but is published as a minor version on purpose. No linked package uses these any more, and staying on the 1.x line means every dependent on `^1` still resolves to a single copy. `@_linked/server` stops filling the index in the same release (`indexShapesIntoMemory` is removed there).
  
  Why: shape metadata is stored as SHACL and read as core's `NodeShapeWire` / `PropertyShapeWire`. `ShapeDetails` held only part of that metadata, and some of what it held was wrong: it stored complex property paths (sequences, alternatives, inverses) as an empty id, and it put `sh:class` into `valueShape`.
  
  Migration:
  
  - Replace the `ShapeDetails` / `PropertyDetails` types with `NodeShapeWire` / `PropertyShapeWire` from `@_linked/core/shapes/nodeShapeWire`.
  - Instead of calling `getShapeIndex()` / `getShapeFromIndex(id)`, read shapes from your store, or from core's registry for compiled shapes (for example `getNodeShape(id)` from `@_linked/core/utils/ShapeClass`).
  - If you imported `PathExpr` through the removed module, import it from `@_linked/core/paths/PropertyPathExpr`.

## 1.11.0

### Minor Changes

- [#78](https://github.com/linked-fw/server-utils/pull/78) [`795f4e6`](https://github.com/linked-fw/server-utils/commit/795f4e65bc02660617b92ac434cd04f3289aa464) Thanks [@flyon](https://github.com/flyon)! - Access on the generic query plane is now declared per store, in the storage config, instead of through a shape registry, authorizers and a protected-node lookup.
  
  **This access model is interim. It needs to be revised and rethought from the ground up.** It is coarse on purpose: a rule covers a whole store and answers per operation, so a store a caller may write can be written anywhere, and a rule cannot see which nodes a query will match.
  
  - `withAccess(store, {read, write})` declares who may query a store through the generic plane (`/call/@_linked/server/*Query` and `LincdAPI` `/api/*`) and returns the store, so it can wrap the store where `linked.backend.storage.js` creates it. A rule is `'none'` (403), `'session'` (401 without a session) or a function `(ctx) => boolean | Promise<boolean>` that receives `{operation, query, ir, shapes, propertyShapes, store, request, linkedAuth}`; `false` answers 403 (401 without a session), and a thrown `ServerCallError` keeps its status. `getStoreAccess(store)` reads it back.
  - A store with no rule, or no rule for the operation, requires a session. In `rpcExposure: 'warn'` an anonymous read under that implicit default is still only logged; declared rules and mutations are enforced in every mode.
  - `checkQueryAccess` maps a query to stores with the same shape→store routing `LinkedStorage` runs it with: the root shape, every written shape, and every other shape it touches except a super shape that only owns an inherited property. The query must satisfy the rule of every store it maps to.
  - Queries backend code runs itself are not affected; only calls inside an HTTP context are checked.
  - Kept: the operation/kind match (400), an unanalysable query (400), the refusal of client-chosen ids for new nodes (403, now `collectClientIds`), and the `rawQueries` setting for raw SPARQL.
  - Removed: `registerProtectedShapes`, `registerQueryAuthorizer`, `getProtectedShapeIds`, `getProtectedClassIds`, `getQueryAuthorizers`, `collectMutationNodes`, `getContainsPredicates`, the `ProtectedNodeCheck`/`ProtectedNodeProbe` types, `QueryAuthorizationContext`/`QueryAuthorizer`/`QueryDenyMode`, and the `probeProtectedNodes` option of `checkQueryAccess`. Apps that registered protected shapes or authorizers move those rules onto their stores with `withAccess`. Two groups of shapes that need different rules need two store objects (they may point at the same dataset).

## 1.10.0

### Minor Changes

- [#76](https://github.com/linked-fw/server-utils/pull/76) [`0273f44`](https://github.com/linked-fw/server-utils/commit/0273f44ad2be326c78aa223fd1d1c235ae3bcfc0) Thanks [@flyon](https://github.com/flyon)! - Raw SPARQL on the generic query plane is now governed by a setting instead of an authorizer hook. `checkQueryAccess` takes `rawQueries: 'off' | 'session'` (the server passes its `server.rawQueries` setting): `'session'`, the default, runs a raw query for any signed-in session, and `'off'` refuses every raw query. `registerRawQueryAuthorizer`, `getRawQueryAuthorizers` and the `RawQueryAuthorizer` / `RawQueryAuthorizationContext` types are removed. The new `RawQueriesMode` type names the setting.
  
  ### Behaviour changes
  
  - A raw query (`/api/select-raw`) now needs a signed-in session (401 without one, in every `rpcExposure` mode), or is refused outright (403) when `rawQueries` is `'off'`. Before, raw queries were refused unless an app registered a raw query authorizer, and a registered authorizer could admit a caller without a session. An app that relied on such an authorizer must now send a session, or keep raw queries off.

## 1.9.0

### Minor Changes

- [#74](https://github.com/linked-fw/server-utils/pull/74) [`e9a2d91`](https://github.com/linked-fw/server-utils/commit/e9a2d91383bdc554e4fbd732bdbfd6c9644f456b) Thanks [@flyon](https://github.com/flyon)! - Declared-callable provider methods, per-call request context, query access rules.
  
  - `utils/callable`: `@callable('public' | 'user')`, `declareCallable(cls, methods)` and `getOwnCallableLevel(cls, method)` declare which provider methods a server may dispatch over RPC. `@internal()`, `declareInternal(cls, methods)` and `isDeclaredInternal(cls, method)` mark methods a server never dispatches over HTTP; the declaration is inherited by subclasses, can be made on a class from another package, and wins over a callable declaration (with a warning). `declareCallable` and `declareInternal` throw a `TypeError` for a name the class has no instance method for.
  - `utils/CallContext` (server-only): an `AsyncLocalStorage` call context with `getCallContext`, `runWithCallContext`, `runAsSystem`, `currentRequest`, `currentResponse` and `requireSessionUser`, plus `httpCallContext(req, res)` and `runInHttpContext(req, res, fn)`, which give each HTTP request one shared context.
  - `BackendProvider.request`/`response` read the current call's context. Assigning them stores the value in that call's context for that provider instance; an assignment made outside any call is ignored with a warning. `initRequest` is a no-op hook. Every handler registered with `registerRoute`, middleware included, runs in the request's context.
  - `utils/QueryAccess` (server-only), the rules for the generic query plane: `registerProtectedShapes`, `registerQueryAuthorizer`, `registerRawQueryAuthorizer` and `checkQueryAccess`. A protected shape covers its nodes as well: a mutation through any shape that would write or delete a node typed with a protected shape's class (or a subclass) is refused, using a `probeProtectedNodes` lookup the server supplies.
  - `JSONParser.parseObject(obj, {shapeClasses: 'allow' | 'warn' | 'reject'})`; `__proto__` keys are dropped.
  - `setupLiveUpdatesMulticore` is internal.
  
  Behaviour changes for apps on the generic query plane (`checkQueryAccess`):
  
  - mutations require a signed-in user in every mode (401);
  - a create may not choose the ids of the nodes it creates (`__id`), 403;
  - raw SPARQL is refused (403) in every mode unless the app registers a raw query authorizer. Raw authorizers run before the session check, and every one of them accepting admits the query with or without a session, so a server-to-server caller can authenticate with a token the authorizer verifies; the context carries the query text, the parsed `body` and, when the server kept it, the received `rawBody`. A raw authorizer must therefore check the caller itself;
  - a query that cannot be analysed is refused (400), as is an operation that does not match the query's kind.

- [#74](https://github.com/linked-fw/server-utils/pull/74) [`e9a2d91`](https://github.com/linked-fw/server-utils/commit/e9a2d91383bdc554e4fbd732bdbfd6c9644f456b) Thanks [@flyon](https://github.com/flyon)! - `getUpdatesSince` now requires a signed-in user (`@callable('user')`) and returns at most 100 updates per call. `LinkedLiveUpdate.send(type, data, {to})` addresses an update to one user account; updates without `to` are still broadcast to every signed-in user.

## 1.8.0

### Minor Changes

- [#72](https://github.com/linked-fw/server-utils/pull/72) [`9eea902`](https://github.com/linked-fw/server-utils/commit/9eea902a78f62039d917cca15959a5742823485d) Thanks [@flyon](https://github.com/flyon)! - Add `Server.setAuthHandler` / `LincdServerProxy.setAuthHandler`, a supported hook for keeping a session alive around server calls: `beforeRequest(url, init)` runs before every HTTP call, and `onUnauthorized(url, response)` on a 401 decides whether the call is sent again, once, with the current default headers. `callCustomShapeMethod` now sends the default headers (except `Content-Type`) and goes through the same hook.

## 1.7.0

### Minor Changes

- [#70](https://github.com/linked-fw/server-utils/pull/70) [`f715a00`](https://github.com/linked-fw/server-utils/commit/f715a00a82d8d6ba9016867143842e28b66e7ec5) Thanks [@flyon](https://github.com/flyon)! - The ontology's prefix label is now `server-utils`, matching its ontologySlug (the package's publicSlug) as every first-party ontology's prefix does. The namespace, `https://linked.cm/ont/server-utils/`, and every term IRI are unchanged, so this is a rename of labels and module paths only.
  
  - The module is `ontologies/server-utils` (registered by `ontologies/server-utils.register`, data in `data/server-utils.json`), and its terms object is `serverUtils`.
  - Full IRIs now compact to `server-utils:`. The JSON-LD `@context` key and its CURIEs moved with it.
  
  Deprecated, still working: the `ontologies/lincd-server-utils` and `ontologies/lincd-server-utils.register` module paths (they re-export / load the new modules), the `lincdServerUtils` terms object (an alias of `serverUtils`), and the `lincd-server-utils` prefix, which still expands (`lincd-server-utils:X` → `https://linked.cm/ont/server-utils/X`) but is no longer what full IRIs compact to. Stored data under the old IRIs is not migrated; clear dev datasets.

## 1.6.0

### Minor Changes

- [#68](https://github.com/linked-fw/server-utils/pull/68) [`dac7599`](https://github.com/linked-fw/server-utils/commit/dac7599d354b0adda0ab83b8c024cacfca2d2f3c) Thanks [@flyon](https://github.com/flyon)! - The server-utils ontology moves from `http://lincd.org/ont/lincd-server-utils/` to `https://linked.cm/ont/server-utils/`, the first-party scheme every public package uses (`https://linked.cm/ont/{publicSlug}/`, next to its shapes at `https://linked.cm/shape/server-utils/`).
  
  No data migration is needed. No stored data is typed with its only term, `Lincd_API_Client`. The only store triple that carried it is the `sh:targetClass` of the synced `Lincd_API_Client` shape description, which boot sync deletes and recreates, so it moves to the new IRI the next time the server starts (with `syncShapesOnBoot: false`, at the next sync). The prefix key (`lincd-server-utils`) and the `ontologies/lincd-server-utils` module are unchanged; code that hard-codes `http://lincd.org/ont/lincd-server-utils/` must be updated.

## 1.5.3

### Patch Changes

- [#65](https://github.com/linked-fw/server-utils/pull/65) [`f704355`](https://github.com/linked-fw/server-utils/commit/f70435582cfb1168c7529c241e470cef115288e6) Thanks [@flyon](https://github.com/flyon)! - Declarations are now always emitted from the source. Twenty-six hand-written `.d.ts` files sat next to the `.ts`/`.tsx` they described; `linked build` copies `src/**/*.d.ts` into `lib/esm` after compiling, so under it they replaced the emitted declarations, and four had drifted — `index` (missing the `shapes/index` and `ServerCallError` imports), `types/RouteConfig`, `types/ShapeDetails` (the old `path` type) and `utils/BackendProvider` (no `registerRoute`). They are deleted; `src/types.d.ts`, the ambient CSS-module declarations, stays.

## 1.5.2

### Patch Changes

- [#59](https://github.com/linked-fw/server-utils/pull/59) [`ae8b29e`](https://github.com/linked-fw/server-utils/commit/ae8b29ea22627becc1ad73c4e92943c417498f70) Thanks [@flyon](https://github.com/flyon)! - Add `shapes/index`, a side-effect-only module that registers every shape this package defines and nothing else (no components, no CSS), so `import '@_linked/server-utils/shapes/index'` loads the shapes in plain node as well as in a bundle. The package entry now imports it instead of listing shapes one by one.

## 1.5.1

### Patch Changes

- [#51](https://github.com/linked-fw/server-utils/pull/51) [`f3ba4cd`](https://github.com/linked-fw/server-utils/commit/f3ba4cd4c33ee8815fa96482fabddb85f9e99151) Thanks [@flyon](https://github.com/flyon)! - Sourcemaps now embed their TypeScript source, so consumers no longer see 'points to missing source files' warnings.

## 1.5.0

### Minor Changes

- [#48](https://github.com/linked-fw/server-utils/pull/48) [`733b5d2`](https://github.com/linked-fw/server-utils/commit/733b5d28052f8fa77fb602f2becb6a688665bb01) Thanks [@flyon](https://github.com/flyon)! - Require `@_linked/core@^2.22.8` (was `^2.21.0`), and pin it in the lockfile.

  The declared range was wide enough that the resolved core depended on whatever the
  consumer — or this repo's own CI, via `package-lock.json` — happened to install. Core
  decides how a shape's IRI is minted, so a stale core made this package emit legacy
  `data.lincd.org` IRIs instead of the `linked.cm` naming scheme. Which IRIs a published
  package produces should not be a function of the installer's dependency tree.

  Minor rather than patch: this raises the minimum core a consumer must resolve, so it
  changes what gets installed rather than only what this package does internally.

## 1.4.7

### Patch Changes

- [#46](https://github.com/linked-fw/server-utils/pull/46) [`0369aaa`](https://github.com/linked-fw/server-utils/commit/0369aaa9dd00191b4d54ae900266a413cf4c5164) Thanks [@flyon](https://github.com/flyon)! - Delete the hand-written `src/utils/Server.d.ts` and `src/utils/LincdServerProxy.d.ts` so the
  declarations are emitted from the `.ts` sources instead.

  Both files shadowed their own source and had drifted, and because they sit next to the source they
  were copied over the correctly emitted `lib/esm/**/*.d.ts` on every build. The published types
  therefore omitted `Server.removeDefaultHeaders`, `LincdServerProxy.removeDefaultHeaders`,
  `LincdServerProxy.UNAUTHENTICATED_ACTION` and the `ServerCallError` re-export, all of which the
  implementation has. No runtime code changes; this is a type-surface fix only.

## 1.4.6

### Patch Changes

- [#44](https://github.com/linked-fw/server-utils/pull/44) [`d9e3986`](https://github.com/linked-fw/server-utils/commit/d9e39867c306202daa02467fc0e8e52101c7d054) Thanks [@flyon](https://github.com/flyon)! - Stop the ok-branch of `fetchBackend` from destroying the payload it tries to
  report. It did `res.json().catch(… res.text() …)`, but `json()` has already
  consumed the stream, so the `text()` threw `body stream already read` and the
  server's real message was lost. The body is now read once as text and parsed
  from that, so an unparseable 200 logs its actual content.

## 1.4.5

### Patch Changes

- [#42](https://github.com/linked-fw/server-utils/pull/42) [`e9dab73`](https://github.com/linked-fw/server-utils/commit/e9dab73db27b83d634c7835dfe6ddca77c091666) Thanks [@flyon](https://github.com/flyon)! - The ontology no longer registers by importing itself.

  It carried `import * as _this from './<prefix>.js'` and passed that namespace to
  `linkedOntology()`. Under `tsc` the self-reference survives; under a bundler it does
  not — Rollup treats it as a circular import and elides it, so the binding is
  `undefined` and a consuming app dies at boot with `_this is not defined`.

  Registration now lives in a `<prefix>.register.ts` sibling, imported from the package
  entry. Nothing changes for consumers: importing this package still registers the
  ontology.

## 1.4.4

### Patch Changes

- [#39](https://github.com/linked-fw/server-utils/pull/39) [`b504c9b`](https://github.com/linked-fw/server-utils/commit/b504c9b9c76da96d85d6ff8ba5b1711ad24fd59a) Thanks [@flyon](https://github.com/flyon)! - `CallConfig.rejectOnError` is now visible to consumers.

  The option has existed and worked for some time, but `src/utils/LincdServerProxy.d.ts` — a
  hand-maintained declaration that shadows `LincdServerProxy.ts` — never gained the field. The
  build copies that file into `lib/`, so the published package advertised a `CallConfig` without
  it, and any consumer passing `rejectOnError` got a type error for a feature that works.

  This patches the one field. The wider problem — fifteen hand-written `.d.ts` files in
  `src/utils/` that shadow their sources and drift from them — is recorded in
  `docs/backlog/001-hand-written-declarations-shadow-the-source.md`.

## 1.4.3

### Patch Changes

- [#21](https://github.com/linked-fw/server-utils/pull/21) [`c15e6f5`](https://github.com/linked-fw/server-utils/commit/c15e6f5c222c2aa4f1205c09ee3caf8c79baa0d2) Thanks [@flyon](https://github.com/flyon)! - `BackendProvider.registerRoute` now guards every handler it registers, so a
  failing provider route reports itself instead of hanging.

  Express 4 ignores the promise an `async` handler returns, so a rejection reached
  no error handler and nothing wrote to the response — the socket stayed open
  until the client timed out, with nothing in the log. An endpoint that threw was
  indistinguishable from a dead server.

  Handlers registered through `registerRoute` now get:

  - **Rejection → 500 + stack.** A throw is logged as
    `[linked] GET /path failed: <stack>` and answered with
    `500 {error: 'internal server error', route: 'GET /path'}`. Middleware
    (registered with `'use'`) forwards to `next(err)` instead of sending JSON,
    since it may not be serving JSON at all.
  - **Hang → a named warning.** A request still unanswered after
    `LINKED_ROUTE_WARN_MS` milliseconds logs
    `[linked] GET /path has not responded after 15000ms`. This covers the case a
    `try/catch` cannot reach: a handler that neither responds nor throws. Default
    15000; set `LINKED_ROUTE_WARN_MS=0` to disable.

  The watchdog only warns and never ends the response, so streaming endpoints are
  unaffected. It is cleared on response end for routes but when the handler
  settles for middleware, so a hanging route is reported once — by its own name —
  rather than once per upstream `use` layer.

  Error-handling middleware (arity 4) is left unwrapped so Express still
  recognises it. No call-site changes are required: existing hand-rolled
  `try/catch` blocks in provider routes keep working and are now a redundant
  second layer rather than the only safety net.

## 1.4.2

### Patch Changes

- [#22](https://github.com/linked-fw/server-utils/pull/22) [`7403d81`](https://github.com/linked-fw/server-utils/commit/7403d81a5a1b4f81eeeaf2f07ab5a0761e5a11c0) Thanks [@abdipramana](https://github.com/abdipramana)! - ## Skip built CSS link during Vite development

  `Html` no longer injects `<link rel="stylesheet" href={assets['main.css']}>` when `assets['__viteDev']` is set. Vite already injects CSS in development; the built stylesheet link caused double-loading / broken asset paths.

  Also drops `.js` from bare `@_linked/core` type import paths in checked-in `.d.ts` files.

## 1.4.1

### Patch Changes

- [#35](https://github.com/linked-fw/server-utils/pull/35) [`7020486`](https://github.com/linked-fw/server-utils/commit/70204869d8a7e5deeaf7b00e9ddccaf73182941e) Thanks [@flyon](https://github.com/flyon)! - Compile the whole `src` folder, and let a bare import resolve under Node10.

  The build only emitted what an entry transitively reached, so any module
  nothing imported was never built — and never type-checked, so it rotted
  quietly. `include` now covers `src/**/*` with tests excluded explicitly.

  `typesVersions` maps every specifier through `lib/esm/*`, so a `types` value
  that already carried that prefix had it applied twice and no consumer on
  classic Node10 resolution could `import` the package by its bare name.

## 1.4.0

### Minor Changes

- [#33](https://github.com/linked-fw/server-utils/pull/33) [`bd7c7a3`](https://github.com/linked-fw/server-utils/commit/bd7c7a3b121392585026cf2aed74e57b4584b5a8) Thanks [@flyon](https://github.com/flyon)! - `PropertyDetails.path` is now `PathExpr` from `@_linked/core`.

  It was `{id: string} | {id: string}[]`, which had drifted out of step with core:
  every consumer passes the path to core helpers (`canonicalPathKey`,
  `normalizePropertyPath`) that take a `PathExpr`, and did so behind casts because
  the declared type did not match. `PathExpr` also admits a bare IRI string, which
  is what the SPARQL readers actually produce.

  `PathExpr` is re-exported from `types/ShapeDetails` — `@_linked/documents` already
  imported it from here, an import that could not resolve before.

  Technically breaking for anyone hand-constructing a `PropertyDetails` with the
  array form `[{id}, {id}]`, which has no `PathExpr` equivalent (a sequence is
  `{seq: [...]}`). A survey found no such caller: nothing in the ecosystem builds or
  reads a path array. Every other previously-valid value stays valid, and values
  that were already being passed — bare strings — become valid for the first time.

  Imported as a TYPE only, so the module still loads no graph runtime.

## 1.3.0

### Minor Changes

- [#30](https://github.com/linked-fw/server-utils/pull/30) [`056622e`](https://github.com/linked-fw/server-utils/commit/056622ed5120d5876ac28d26418c189d6a9f1aee) Thanks [@flyon](https://github.com/flyon)! - Html: add `crossorigin="anonymous"` to route asset links whose origin differs
  from the page's, so releases served from a CDN preload and load correctly. The
  preload and the stylesheet for one href always make the same decision, so a
  cross-origin stylesheet is never fetched twice. Same-origin hrefs are rendered
  exactly as before — nothing changes for apps that serve their own assets.

  The pre-hydration CSS check now treats a `SecurityError` from `sheet.cssRules`
  as "ready" instead of "not ready": a cross-origin sheet without CORS can never
  be inspected, and waiting on it only held the loader up until the 2s fallback.

## 1.2.1

### Patch Changes

- [#28](https://github.com/linked-fw/server-utils/pull/28) [`7dc41b8`](https://github.com/linked-fw/server-utils/commit/7dc41b87a2cb73f50da4fa0f9b13b8eb600eaa65) Thanks [@flyon](https://github.com/flyon)! - Declare npm as the package manager for this repo, convert the build scripts off `yarn`, and mark `package-lock.json` as a generated file.

## 1.2.0

### Minor Changes

- [#24](https://github.com/linked-cm/server-utils/pull/24) [`136984c`](https://github.com/linked-cm/server-utils/commit/136984ce0f0bcbf92451a0bf551139e0a81d900f) Thanks [@flyon](https://github.com/flyon)! - Add an opt-in to reject failed server calls. Pass `{ method, rejectOnError: true }` to `Server.call` (or `LincdServerProxy.call`) and a non-2xx response rejects with a `ServerCallError` carrying the HTTP `status` and the server's `{error}` message, instead of resolving `undefined`. On the backend's local server path the opt-in rejects an unmatched call with status 501 and wraps a provider error as status 500. Without the opt-in, behaviour is unchanged. `ServerCallError` is exported from `utils/Server` and `utils/LincdServerProxy`.

## 1.1.1

### Patch Changes

- [#19](https://github.com/linked-cm/server-utils/pull/19) [`db0e6b9`](https://github.com/linked-cm/server-utils/commit/db0e6b999ef34acf69bd283d6717e35f8bb8249e) Thanks [@flyon](https://github.com/flyon)! - Pin `AppContext` on `globalThis` so module re-evaluation cannot fork it.

  The dev server loads this module on two different lifecycles: `LinkedServer`
  imports `AppContextProvider` statically and is instantiated once at boot, while
  the consumers below it (`AppRoot`, `Html`) arrive via
  `vite.ssrLoadModule('/src/App.tsx')`, which is re-evaluated on every full SSR
  invalidation. Because `server-utils` is bundled into the SSR graph, a bare
  `createContext` call then handed the consumers a NEW context object while the
  provider still held the boot-time one. `useAppContext()` found no matching
  provider, returned null, and every SSR render threw "Cannot destructure property
  'isNativeApp' of useAppContext()".

  The stale provider is pinned inside the long-lived server object, so this never
  recovered on its own: a single HMR page reload could flip a working dev server
  into serving 500s on every request until the process was restarted. It also
  presented as a bare "SSR timed out" rather than the real error, because
  `onShellError` did not answer the request (fixed separately in `@_linked/server`).

  Pinning the context object on `globalThis` keeps provider and consumer on one
  context across re-evaluations.

## 1.1.0

### Minor Changes

- [#17](https://github.com/linked-cm/server-utils/pull/17) [`41db1b2`](https://github.com/linked-cm/server-utils/commit/41db1b20d5e17e313359db9d06edb21762ca53bb) Thanks [@flyon](https://github.com/flyon)! - - `Server.call` now retries transient failures (connection-level rejections and 502/503/504) with exponential backoff, so a dropped socket / gateway blip under load no longer fails the request hard. 4xx and plain 500 are not retried (the server already processed the request).
  - Published **ESM-only** (dropped the CJS build). No CJS `require` consumers remained; this matches the rest of the `@_linked/*` fleet and lets the build resolve `@_linked/core`'s `exports` map.

## 1.0.10

### Patch Changes

- [#15](https://github.com/linked-cm/server-utils/pull/15) [`66ff3b0`](https://github.com/linked-cm/server-utils/commit/66ff3b0c6284025776527700f8d782ace447aec2) Thanks [@flyon](https://github.com/flyon)! - `Server.removeDefaultHeaders(...names)` / `LincdServerProxy.removeDefaultHeaders(...names)` — remove default headers previously set via `addDefaultHeaders` (used by scoped request contexts like a host app's data routing to tear down routing headers on unmount).

## 1.0.9

### Patch Changes

- [#12](https://github.com/linked-cm/server-utils/pull/12) [`ce41a57`](https://github.com/linked-cm/server-utils/commit/ce41a57f2f80ed22d0f164b89216ba14a3a48254) Thanks [@flyon](https://github.com/flyon)! - `BackendProvider` gains `registerRoute(method, path, ...handlers)` + `disposeRoutes()` — register express routes/middleware that are tracked and torn down on HMR reload (so backend source changes don't stack duplicate middleware). Used by `@_linked/auth`'s `dispose()`. Fixes `this.registerRoute is not a function` on boot.

  Also: `Server.ts` re-exports `CallConfig` with `export type` (it's an interface) — fixes the runtime ESM error "does not provide an export named 'CallConfig'".

## 1.0.8

### Patch Changes

- [#8](https://github.com/linked-cm/server-utils/pull/8) [`9dcc606`](https://github.com/linked-cm/server-utils/commit/9dcc606d44be53d3ef7cda0339269c3aa6d06019) Thanks [@flyon](https://github.com/flyon)! - loadData: ESM-only JSON import — drop the dead CJS branch, add the `{ with: { type: 'json' } }` import attribute.

## 1.0.7

### Patch Changes

- [#9](https://github.com/linked-cm/server-utils/pull/9) [`5967596`](https://github.com/linked-cm/server-utils/commit/59675969a08827982106e82c7c42e3fab517b7e6) Thanks [@flyon](https://github.com/flyon)! - Serialization: replace removed `CoreMap` with native `Map` (core dropped CoreMap in `b2de3ad`). Fixes `Cannot find module @_linked/core/collections/CoreMap` on a clean install.

## 1.0.6

### Patch Changes

- [#5](https://github.com/linked-cm/server-utils/pull/5) [`88cb730`](https://github.com/linked-cm/server-utils/commit/88cb730784ceffabb187d44eb3b8d3279e38aac5) Thanks [@flyon](https://github.com/flyon)! - Rebuild + republish. The 1.0.5 tarball was missing all `.js` files (only `.d.ts` shipped) because `yarn linked build` was silently failing inside CI at the dual-package step. Switch to the explicit per-step build pattern that `@_linked/cli` itself uses (`rimraf && build-esm && build-cjs && copy-to-lib && dual-package`), which fails loudly per step and produces complete `lib/esm/` + `lib/cjs/` output with their dual-package `package.json` markers.

## 1.0.5

### Patch Changes

- [#4](https://github.com/linked-cm/server-utils/pull/4) [`620ff0f`](https://github.com/linked-cm/server-utils/commit/620ff0f7b815ceb19117a78ec7fc4fb5191a5916) Thanks [@flyon](https://github.com/flyon)! - `initFrontend` now returns `Promise<void>` (was `Promise<unknown>`), so callers can await it without an explicit cast.

  Also: the `build` script now requires `lib/esm` and `lib/cjs` to exist after compile, so a silently-failing build no longer produces an empty published tarball.

- [`6965162`](https://github.com/linked-cm/server-utils/commit/696516211de3a2a8b5b1f863f118b467c18330ee) - `LincdServerProxy.parseShape`: prefer the `packageName` stored on the shape constructor (set by `@_linked/core` during `linkedPackage()` registration) instead of extracting it from the URI. The URI form passes through `URI.sanitize` which is lossy (`@_linked/server` → `-_linked-server`), so the sanitized segment can't round-trip as a Node module specifier. Falls back to URI parsing for shapes predating the `packageName` property.

  Also: restore previously-deleted `src/types.d.ts` (CSS module declarations) needed by tsconfig.

## 1.0.4

### Patch Changes

- [`887c3cc`](https://github.com/linked-cm/server-utils/commit/887c3cca90a0dddbc14b70088302b0459da36e0d) - Initial release under the new publishing setup.
