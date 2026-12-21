---
summary: >
  Client RPC and SSR frontendData parse with JSONParser so JSONWriter markers
  (`__dt` Dates, shape/collection refs) revive instead of staying plain objects.
---

# 010 — Revive JSONWriter markers on the client RPC path

## PR

**What changed.** HTTP and SSR payloads written with `JSONWriter` are parsed
with `JSONParser` on the client:

- `LincdServerProxy.fetchBackend` (`Server.call`) — `JSON.parse` → `JSONParser.parse`
- `LincdServerProxy.callCustomShapeMethod` — `res.json()` → text + `JSONParser.parse`
- `initFrontend` — `JSON.parse` of `#request-json` → `JSONParser.parse`

Error bodies in `toServerCallError` stay on plain `JSON.parse` (plain `{error}`
only). Parse failures on `callCustomShapeMethod` still reject (previous
`res.json()` behaviour); `fetchBackend` still resolves `undefined` on a bad
200 body. A null-safe guard was added before reading `__action` on the custom
path.

**Verification.**

- `npm run test:unit`:

  ```
  Test Suites: 5 passed, 5 total
  Tests:       74 passed, 74 total
  ```

- `npm run test:calls`:

  ```
  tests 119
  pass 119
  fail 0
  ```

- Manual: an instance overview that shows an `xsd:dateTime` value no longer
  throws when the wire value was `{__dt: …}`; the value renders as a date.

**Deviations.** None from the intended Writer↔Parser contract. Outbound
client→server args still use `JSON.stringify` (ISO strings for `Date`), not
`JSONWriter`; forms that need typed dates continue to convert on the server.

**Follow-ups.**

- Optional: assert `__dt` revival on `callCustomShapeMethod` and a small
  `initFrontend` unit test (deferred; unit path covered for `fetchBackend`).
- Optional: restore outbound `JSONWriter` for request args (separate change).

Changeset: patch (`.changeset/revive-rpc-dates.md`).

## Design

The server already serialises with `JSONWriter` (`Date` → `{__dt}`). The client
proxy dropped `JSONParser` during earlier graph-model cleanup and never restored
it when Writer/Parser were rebuilt. Restoring Parser on responses is the fix;
UI coerce of `{__dt}` remains a possible safety net in host UIs but is not
required once this lands.

## Tests

- `LincdServerProxy.responseBody.test.ts` — non-JSON 200 diagnostics, plain
  JSON parse, `__dt` → `Date`
- `LincdServerProxy.authHandler.test.ts` — same core stubs so Proxy+Parser load
  under Jest
- Existing `test/json-parser-rpc.test.mjs` and Server.call HTTP suites unchanged
  and green
