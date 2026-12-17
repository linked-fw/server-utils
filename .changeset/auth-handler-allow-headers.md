---
'@_linked/server-utils': minor
---

An auth handler can now keep a request from going out as another user. server-utils records the
default headers when a call is made; when they differ as the request is about to go out (after
`beforeRequest`, or before a 401 is sent again, including the automatic resend when the headers
changed in flight), it asks the new optional `allowHeaders(url, made, current, call)` hook. When it
answers `false` the request is not sent and the caller gets a 401. Every hook also gets a per-call
context object as its last argument. Handlers without `allowHeaders` behave as before.
