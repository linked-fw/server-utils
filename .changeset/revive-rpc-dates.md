---
'@_linked/server-utils': patch
---

Parse `Server.call`, `callCustomShapeMethod` and `initFrontend` payloads with
`JSONParser`, so values the server writes with `JSONWriter` arrive typed:
`Date`s, shapes and collections instead of `{__dt}`, `{__s}` and `{__type}`
objects.
