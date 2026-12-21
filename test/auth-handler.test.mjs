// Runs against the build output: `npm run build && npm test`.
// The auth handler decides whether a request may go out with headers that differ from the ones
// the call was made with: a request must never be sent, or sent again, as another user.
import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { LincdServerProxy } from '../lib/esm/utils/LincdServerProxy.js';

const originalFetch = globalThis.fetch;
const originalWarn = console.warn;

afterEach(() => {
  globalThis.fetch = originalFetch;
  console.warn = originalWarn;
  LincdServerProxy.setAuthHandler(null);
  LincdServerProxy.removeDefaultHeaders('Authorization');
});

const signInAs = (who) => LincdServerProxy.addDefaultHeaders({ Authorization: `Bearer ${who}` });

/**
 * These probes decide by headers: the handler records the headers a call was made with in
 * `call` (in `beforeRequest`) and compares them with the current default headers.
 */
function byHeaders(handler) {
  if (!handler?.allowHeaders) return handler;
  const { beforeRequest, allowHeaders } = handler;
  return {
    ...handler,
    beforeRequest(url, init, call) {
      call.made ??= { ...LincdServerProxy.defaultHeaders };
      return beforeRequest?.(url, init, call);
    },
    allowHeaders: (url, call) =>
      allowHeaders(url, { ...call.made }, { ...LincdServerProxy.defaultHeaders }, call),
  };
}
const setHandler = (handler) => LincdServerProxy.setAuthHandler(byHeaders(handler));

/**
 * A fake server: answers each request with the next status; `during(n)` runs while request n is
 * in flight (to change the headers meanwhile). Records who each request was sent as.
 */
function server(statuses, during = {}) {
  const sentAs = [];
  globalThis.fetch = async (url, init) => {
    const n = sentAs.length;
    sentAs.push(init.headers?.Authorization?.replace('Bearer ', '') ?? null);
    await during[n]?.();
    return new Response('{}', { status: statuses[n] ?? 200 });
  };
  console.warn = () => {};
  return sentAs;
}

const send = () =>
  new LincdServerProxy('http://example.test')['fetchWithAuth'](
    'http://example.test/call/pkg/m',
    () => ({ method: 'POST', headers: { ...LincdServerProxy.defaultHeaders } }),
    0
  );

/** A handler that allows only headers for the user the call was made for. */
const sameUserOnly = (log = []) => ({
  allowHeaders: (url, made, current) => {
    log.push([made.Authorization ?? null, current.Authorization ?? null]);
    return made.Authorization === current.Authorization?.replace(/-v\d+$/, '');
  },
});

describe('auth handler: a request goes out only for the user it was made for', () => {
  it('a 401 is not resent when another user signed in meanwhile', async () => {
    signInAs('ada');
    setHandler(sameUserOnly());
    const sentAs = server([401, 200], { 0: () => signInAs('bob') });
    const res = await send();
    assert.equal(res.status, 401);
    assert.deepEqual(sentAs, ['ada']);
  });

  it('control: a 401 is resent when the same user got a new token meanwhile', async () => {
    signInAs('ada');
    setHandler(sameUserOnly());
    const sentAs = server([401, 200], { 0: () => signInAs('ada-v2') });
    const res = await send();
    assert.equal(res.status, 200);
    assert.deepEqual(sentAs, ['ada', 'ada-v2']);
  });

  it('a 401 is not resent when the user signed out meanwhile', async () => {
    signInAs('ada');
    setHandler(sameUserOnly());
    const sentAs = server([401, 200], { 0: () => LincdServerProxy.removeDefaultHeaders('Authorization') });
    const res = await send();
    assert.equal(res.status, 401);
    assert.deepEqual(sentAs, ['ada']);
  });

  it('a refresh after a 401 that comes back as another user does not resend the call', async () => {
    signInAs('ada');
    const handler = { ...sameUserOnly(), onUnauthorized: () => (signInAs('bob'), true) };
    setHandler(handler);
    const sentAs = server([401, 200]);
    const res = await send();
    assert.equal(res.status, 401);
    assert.deepEqual(sentAs, ['ada']);
  });

  it('control: a refresh after a 401 for the same user resends the call', async () => {
    signInAs('ada');
    const handler = { ...sameUserOnly(), onUnauthorized: () => (signInAs('ada-v2'), true) };
    setHandler(handler);
    const sentAs = server([401, 200]);
    const res = await send();
    assert.equal(res.status, 200);
    assert.deepEqual(sentAs, ['ada', 'ada-v2']);
  });

  it('a request is not sent at all when beforeRequest switched to another user', async () => {
    signInAs('ada');
    const handler = { ...sameUserOnly(), beforeRequest: () => signInAs('bob') };
    setHandler(handler);
    const sentAs = server([200]);
    const res = await send();
    assert.equal(res.status, 401);
    assert.equal(res.statusText, 'Session changed');
    assert.deepEqual(sentAs, []);
  });

  it('control: a request is sent when beforeRequest refreshed the same user', async () => {
    signInAs('ada');
    const handler = { ...sameUserOnly(), beforeRequest: () => signInAs('ada-v2') };
    setHandler(handler);
    const sentAs = server([200]);
    const res = await send();
    assert.equal(res.status, 200);
    assert.deepEqual(sentAs, ['ada-v2']);
  });

  it('allowHeaders is asked also while the headers are unchanged: the same user goes out', async () => {
    signInAs('ada');
    const log = [];
    setHandler(sameUserOnly(log));
    const sentAs = server([200]);
    await send();
    assert.deepEqual([sentAs, log.length], [['ada'], 1]);
  });

  it('a session that changed without the headers (cookies) is refused with unchanged headers', async () => {
    // no Authorization header at all: the session lives in cookies and was ended meanwhile
    let session = 1;
    setHandler({
      beforeRequest: (url, init, call) => {
        call.session = session;
        session = 2; // e.g. a sign-out while the call waited on a refresh
      },
      allowHeaders: (url, made, current, call) => call.session === session,
    });
    const sentAs = server([200]);
    const res = await send();
    assert.equal(res.status, 401);
    assert.deepEqual(sentAs, []);
  });

  it('a failing allowHeaders keeps the request in', async () => {
    signInAs('ada');
    setHandler({
      beforeRequest: () => signInAs('bob'),
      allowHeaders: () => {
        throw new Error('broken');
      },
    });
    const sentAs = server([200]);
    const res = await send();
    assert.equal(res.status, 401);
    assert.deepEqual(sentAs, []);
  });

  it('without allowHeaders a handler keeps the earlier behaviour (resend on changed headers)', async () => {
    signInAs('ada');
    setHandler({});
    const sentAs = server([401, 200], { 0: () => signInAs('bob') });
    const res = await send();
    assert.equal(res.status, 200);
    assert.deepEqual(sentAs, ['ada', 'bob']);
  });

  it('every hook of one call gets the same call context, a new one per call', async () => {
    signInAs('ada');
    const seen = [];
    setHandler({
      beforeRequest: (url, init, call) => {
        call.madeFor = 'ada';
        seen.push(call);
      },
      onUnauthorized: (url, res, call) => (seen.push(call), signInAs('ada-v2'), true),
      allowHeaders: (url, made, current, call) => (seen.push(call), call.madeFor === 'ada'),
    });
    server([401, 200, 200]);
    await send();
    await send();
    // first call: beforeRequest, allowHeaders, onUnauthorized, allowHeaders; second: two more
    assert.equal(seen.length, 6);
    assert.ok(seen.slice(0, 4).every((c) => c === seen[0]), 'one context for the first call');
    assert.ok(seen[4] === seen[5] && seen[4] !== seen[0], 'a new context for the second call');
  });
});
