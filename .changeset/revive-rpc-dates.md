---
'@_linked/server-utils': patch
---

Parse `Server.call`, `callCustomShapeMethod`, and SSR `initFrontend` response
bodies with `JSONParser` so JSONWriter markers revive on the client:

- `{__dt}` → `Date`
- shape / collection markers (`__s`, `__type`, …) as before on the server path

Plain `JSON.parse` / `res.json()` left those markers as plain objects, so UIs
that expect a `Date` (for example `xsd:dateTime` properties) could fail when
rendering RPC results.
