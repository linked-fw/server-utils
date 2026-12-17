---
'@_linked/server-utils': minor
---

An auth handler can now keep a request from going out as another user. Before each request goes
out (after `beforeRequest`, and before a 401 is sent again, including the automatic resend when the
headers changed in flight) server-utils asks the new optional `allowHeaders(url, call)` hook. Unless
it answers `true` the request is not sent and the caller gets a 401 (`Session changed`, no
unauthenticated action); an approved request is built from the approved headers. Every hook also
gets a per-call context object `call` as its last argument, where the handler records the session
the call was made in. Handlers without `allowHeaders` behave as before.
