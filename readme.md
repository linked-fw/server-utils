# lincd-server-utils

provides a set of utilities for applications with a lincd-server backend.

## Server

```tsx
import { Server } from 'lincd-server-utils/lib/utils/Server';
```

Call the server from the frontend.

### Failed calls

By default a call that fails with a non-2xx response logs a warning and resolves `undefined`.

To reject instead, pass a `CallConfig` with `rejectOnError: true` as the method:

```tsx
import { Server, ServerCallError } from '@_linked/server-utils/utils/Server';

try {
  const result = await Server.call(this, { method: 'readQuery', rejectOnError: true }, query);
} catch (err) {
  if (ServerCallError.is(err)) {
    err.status; // e.g. 500 (provider threw) or 501 (no provider for the call)
    err.message; // the server's {error} message, or the status text
  }
}
```

With the opt-in a successful call still resolves whatever the provider returned, including `null` or `undefined`.

On the backend, `Server.call` calls the local server directly and follows the same rules:

- **No provider.** A call that no provider handles resolves `undefined` by default. With `rejectOnError` it rejects with status 501.
- **Provider throws.** A provider method that throws always rejects. With `rejectOnError` the rejection is a `ServerCallError` with status 500, and the original error is kept as `cause`.

### Authentication hook

An auth package keeps a session alive around server calls by registering an `AuthHandler`. server-utils has no knowledge of tokens: the handler changes the default headers (`Server.addDefaultHeaders` / `Server.removeDefaultHeaders`), and each request's headers are built after the hook has run.

```tsx
import { Server } from '@_linked/server-utils/utils/Server';

Server.setAuthHandler({
  // before every request: e.g. refresh a token that has already expired
  async beforeRequest(url, init, call) {
    call.session ??= currentSession(); // the session this call is made in
    if (tokenExpired()) await refresh(); // refresh() calls Server.addDefaultHeaders(...)
  },
  // after a 401: resolve true to send the request again, once, with the current default headers
  async onUnauthorized(url, response) {
    return refresh();
  },
  // before each request goes out: is it still the session the call was made in?
  allowHeaders(url, call) {
    return call.session === currentSession();
  },
});
```

- **Which calls.** Every call made over HTTP: `Server.call`, `Server.customPost` and `Server.callCustomShapeMethod`. Calls made directly against the local server on the backend do not use it. There is one handler; setting another replaces it and `null` removes it.
- **`init` is a preview.** To change what is sent, change the default headers.
- **401 only.** A 403 means the caller is known and not allowed; refreshing does not help, so it is not passed to `onUnauthorized`.
- **At most one retry per call.** The retry's response goes to the caller as is: a second 401 is not passed to `onUnauthorized` again. If the default headers changed while the request was in flight (another call refreshed meanwhile), a 401 is retried once without asking.
- **A request goes out only for whom it was made.** Before each request goes out (after `beforeRequest`, and before a 401 is sent again) server-utils asks `allowHeaders(url, call)`, also when the headers are unchanged, since a session kept in cookies changes without them. Anything but `true` means the request would go out for someone else, and the caller gets a 401 (`statusText` `Session changed`) instead. An approved request is built from the headers that were approved; if they changed during the check, it is checked again, up to 5 times, then refused, so the hook must not change the default headers itself. Without `allowHeaders` such requests are sent, as before. A request refused this way does not fire the unauthenticated action. An older copy of this package in the same app shares the handler but never asks `allowHeaders` and passes no `call` to the other hooks.
- **Per-call context.** Each hook gets a last argument `call`, one object per server call: keep there what identifies the call (e.g. the session it was made in).
- **Concurrency.** Retry state belongs to each call. Making concurrent refreshes share one round trip is the handler's job.
- **A throwing hook** is logged and treated as "no change" / "do not retry"; the call goes on. A throwing `allowHeaders` counts as `false`.
- **Response actions are not retried.** A provider that answers `200` with a response action (for example `@_linked/auth`'s `ENFORCE_SIGNIN`) has already run, and may have written something before deciding the caller is not signed in, so sending the request again is not safe. Response actions keep going to `Server.registerActionHandler`.

`callCustomShapeMethod` sends the default headers, except `Content-Type` (its body is often `FormData`, which needs the browser to set the boundary). Headers passed to it win. Its body is sent again on a retry, so use a body that can be (a string, `FormData`, a `Blob`), not a stream.

## Which provider methods a client may call

A provider method is reachable over `/call/...` only when it is declared. TypeScript `private` and `protected` do not exist at runtime, so the declaration is what decides. There are three declarations, all in `@_linked/server-utils/utils/callable` (no server imports, safe to load on the client):

- `@callable('public' | 'signed-in')` on an instance method, or `declareCallable(Cls, {method: level})` in plain JS. `'user'` is a deprecated alias of `'signed-in'`, treated exactly like it.
- `@internal()` on an instance method, or `declareInternal(Cls, ['method'])`. It also works on a class you import from another package.
- No declaration at all.

What each one does when a client calls the method:

| Declaration | Over HTTP |
| --- | --- |
| `@callable('public')` | Anyone may call it, signed in or not. |
| `@callable('signed-in')` | Without a session the server answers `401` before the method body runs. The body reads the user from the call context, never from its arguments. |
| undeclared | Depends on `server.rpcExposure` in `@_linked/server`: in `warn` mode (the default) it runs and is logged once; in `enforce` mode it is `501`, as if the method did not exist. |
| `@internal()` | Never dispatched over HTTP, in any mode (`501`), even when it is also declared callable. Backend code still calls it with `Server.call`. |

**A method that acts for a signed-in user must be declared `@callable('signed-in')` and read the user with `requireSessionUser()`.** `'public'` lets anyone in, and a user id in the arguments is whatever the client sent.

```ts
import { BackendProvider } from '@_linked/server-utils/utils/BackendProvider';
import { callable, internal } from '@_linked/server-utils/utils/callable';
import { requireSessionUser } from '@_linked/server-utils/utils/CallContext';

export default class NotesBackendProvider extends BackendProvider {
  @callable('public')
  getPublicNotes() {
    return loadPublicNotes();
  }

  @callable('signed-in')
  getMyNotes() {
    const user = requireSessionUser(); // the session's user account, not an argument
    return loadNotesOf(user);
  }

  @internal()
  purgeNotes(olderThan: Date) {
    // only reachable from backend code
  }
}
```

`requireSessionUser()` throws a `401` `ServerCallError` in an HTTP call without a session, so it is also the check for a method whose declaration someone forgets.

Some rules worth knowing:

- Only instance methods can be declared; a static method or a misspelt name throws a `TypeError`.
- A subclass that overrides a declared method without redeclaring it keeps the strictest level declared up its class chain (`'signed-in'` over `'public'`). `@internal()` is inherited by overrides and wins over a callable declaration (with a warning).
- Backend-to-backend calls (`Server.call` on the server) skip these checks, internal methods included.

### Work with no user: `runAsSystem`

Every HTTP call runs in a call context that carries its request, so the user of a call follows everything it awaits or schedules. Work that is not done for that user, such as a job, a timer or a queue consumer started from inside a request, must be wrapped in `runAsSystem`, or it keeps running as that request's user:

```ts
import { runAsSystem } from '@_linked/server-utils/utils/CallContext';

runAsSystem(() => startNightlyReindex(), 'nightly reindex');
```

Inside a system context `requireSessionUser()` throws a plain `Error` (there is no user to take); code there that acts for a user gets that user passed explicitly. `getCallContext()` returns `{kind: 'http', request, response}` or `{kind: 'system', reason}`.

### Work for a user, outside their request: `runAsDelegate`

Some work is done for a known user but not inside that user's request: an endpoint that checks a
per-connection credential and then acts as the person it belongs to, for example. Run it in a
delegated context:

```ts
import { runAsDelegate, requireSessionUser, currentDelegate } from '@_linked/server-utils/utils/CallContext';

await runAsDelegate(userAccount, { id: connectionIri, label: 'Notes agent', via: 'mcp' }, async () => {
  requireSessionUser(); // userAccount
  currentDelegate();    // { id, label, via }
});
```

- `requireSessionUser()` returns the user; `currentDelegate()` returns who is acting for them
  (`undefined` in every other context). There is no request or response: `currentRequest()`,
  `currentResponse()` and a provider's `this.request` are `undefined`.
- `getCallContext()` returns `{kind: 'delegated', userAccount, delegate, linkedAuth}`, where
  `linkedAuth` is `{userAccount, delegate}`, the shape a request's `linkedAuth` has.
- **It is never trusted.** Unlike `system` work, a delegated call is checked by the generic query
  plane exactly like an HTTP call (`checkQueryAccess`): its user is its session. A store's access
  function gets `linkedAuth.userAccount`, the `delegate`, and `request: undefined`; a function
  that needs a request must refuse without one.
- The caller decides that the delegate may act for the user (it checked the credential).
  `runAsDelegate` throws a `TypeError` without a user account or without a delegate id.
- Code that branches on `getCallContext().kind` and treats "not `http`" as trusted needs a look
  before it runs inside a delegated call.

## LinkedEmail

Send emails from anywhere in the backend.

Make sure to install an email client first, like `lincd-zeptomail`.
By adding `lincd-zeptomail` to your project (in package.json), it will automatically be used as the default email client.

After this, you can send emails from anywhere in the backend.

```tsx
LinkedEmail.sendEmail({
  ...
});
```

### Setting a default provider

If you want to implement an email client, you can use `LinkedEmail.setDefaultProvider` to set the default email client.
You can do this in the constructor of your backend provider. Here is an example:

```tsx
import { LinkedEmail } from 'lincd-server-utils/lib/utils/LinkedEmail';
// import your email client from this package
import { MyMailClient } from './utils/MyMailClient';
import { BackendProvider } from 'lincd-server-utils/lib/utils/BackendProvider';
export class MyBackendProvider extends BackendProvider {
  constructor(s) {
    super(s);
    LinkedEmail.setDefaultProvider(new MyMailClient());
  }
}
```

## Shared state and error brands

A module of this package can be evaluated twice in one runtime (Vite's SSR runner and Node under
`linked start`, or two browser bundles). State that callers set — `Server.setLocalServer`,
`addDefaultHeaders`, `setAuthHandler`, `registerActionHandler`, `LinkedEmail.setDefaultProvider`,
the live-update log, request data — is kept on `globalThis` with `sharedState` from
`@_linked/core`, so every copy sees it. `ServerCallError` is branded: match it with
`isLinkedError(err, ServerCallError)` from `@_linked/core` (or `ServerCallError.is(err)`), not
`instanceof`. New code follows the same rules; see
[shared state and error brands](https://github.com/linked-fw/cli/blob/main/docs/architecture/shared-state-and-error-brands.md).
