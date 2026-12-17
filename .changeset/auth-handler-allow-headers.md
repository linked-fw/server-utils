---
'@_linked/server-utils': minor
---

An auth handler can now keep a request from going out as another user. server-utils records the
default headers when a call is made, and before each request goes out (after `beforeRequest`, and
before a 401 is sent again, including the automatic resend when the headers changed in flight) asks
the new optional `allowHeaders(url, made, current, call)` hook. Unless it answers `true` the
request is not sent and the caller gets a 401 (`Session changed`, no unauthenticated action); an
approved request is built from the approved headers. Every hook also gets a per-call
context object as its last argument. Handlers without `allowHeaders` behave as before.
