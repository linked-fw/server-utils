// Red-team round 2 (213022b). Run: node --test test/redteam/
// (Probes of the second review, kept as regression tests.)
import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';

const LIB = new URL('../lib/esm/', import.meta.url).href;
const { LincdServerProxy } = await import(LIB + 'utils/LincdServerProxy.js');

const originalFetch = globalThis.fetch;
const originalWarn = console.warn;
afterEach(() => {
  globalThis.fetch = originalFetch;
  console.warn = originalWarn;
  LincdServerProxy.setAuthHandler(null);
  LincdServerProxy.removeDefaultHeaders('Authorization');
  LincdServerProxy.actionHandlers.delete(LincdServerProxy.UNAUTHENTICATED_ACTION);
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
const signOut = () => LincdServerProxy.removeDefaultHeaders('Authorization');
const tick = (ms = 2) => new Promise((r) => setTimeout(r, ms));
const userOf = (h) => h.Authorization?.replace(/^Bearer /, '').replace(/-v\d+$/, '') ?? null;
const sameUser = (u, m, c) => userOf(m) === userOf(c);
function server(statuses, during = {}) {
  const sentAs = [];
  globalThis.fetch = async (url, init) => {
    const n = sentAs.length;
    sentAs.push(init.headers?.Authorization?.replace('Bearer ', '') ?? null);
    await during[n]?.();
    return new Response('{"ok":1}', { status: statuses[n] ?? 200 });
  };
  console.warn = () => {};
  return sentAs;
}
function countAction() {
  const fired = { n: 0 };
  LincdServerProxy.registerActionHandler(LincdServerProxy.UNAUTHENTICATED_ACTION, () => fired.n++);
  return fired;
}
const proxy = () => new LincdServerProxy('http://example.test');

describe('F1: a refused RESEND returns the server 401 unmarked -> unauthenticated action fires while bob is signed in', () => {
  it('NEG in-flight switch to bob, 401 for ada: not resent, but must not fire the unauthenticated action', async () => {
    signInAs('ada');
    setHandler({ allowHeaders: sameUser });
    const fired = countAction();
    const sentAs = server([401, 200], { 0: () => signInAs('bob') });
    await assert.rejects(proxy().call('pkg', 'm'));
    assert.deepEqual(sentAs, ['ada']);
    assert.equal(fired.n, 0, 'unauthenticated action fired for a call refused because the session changed (bob is signed in)');
  });
  it('NEG onUnauthorized refresh comes back as bob: not resent, must not fire the action', async () => {
    signInAs('ada');
    setHandler({ allowHeaders: sameUser, onUnauthorized: () => (signInAs('bob'), true) });
    const fired = countAction();
    const sentAs = server([401, 200]);
    await assert.rejects(proxy().call('pkg', 'm'));
    assert.deepEqual(sentAs, ['ada']);
    assert.equal(fired.n, 0);
  });
  it('CTRL first-send refusal (bob signs in during beforeRequest): action not fired', async () => {
    signInAs('ada');
    setHandler({ beforeRequest: () => tick(), allowHeaders: sameUser });
    const fired = countAction();
    const sentAs = server([200]);
    const p = proxy().call('pkg', 'm');
    signInAs('bob');
    await assert.rejects(p, /Session changed/);
    assert.deepEqual([sentAs, fired.n], [[], 0]);
  });
  it('CTRL genuine 401, nothing changed: action fires once', async () => {
    signInAs('ada');
    setHandler({ allowHeaders: sameUser, onUnauthorized: () => false });
    const fired = countAction();
    server([401]);
    await assert.rejects(proxy().call('pkg', 'm'));
    assert.equal(fired.n, 1);
  });
});

describe('F2: 5-attempt loop refuses a same-user call when allowHeaders itself refreshes the token', () => {
  it('a hook that changes the headers on every check is refused after 5 checks (documented)', async () => {
    signInAs('ada');
    let k = 0, asked = 0;
    setHandler({
      beforeRequest: () => signInAs('ada-v' + ++k),
      allowHeaders: async (u, m, c) => { asked++; signInAs('ada-v' + ++k); return sameUser(u, m, c); },
    });
    const sentAs = server([200]);
    const r = await proxy().call('pkg', 'm').then(() => 'sent', (e) => e.message);
    // fails closed: the hook must not change the default headers itself
    assert.deepEqual([r, sentAs, asked], ['Not authenticated: 401 Session changed', [], 5]);
  });
  it('CTRL allowHeaders that renews once (expired token) -> sent after 2 checks', async () => {
    signInAs('ada');
    let renewed = false, asked = 0;
    setHandler({
      beforeRequest: () => signInAs('ada-v1'),
      allowHeaders: async (u, m, c) => { asked++; if (!renewed) { renewed = true; signInAs('ada-v2'); } return sameUser(u, m, c); },
    });
    const sentAs = server([200]);
    await proxy().call('pkg', 'm');
    assert.deepEqual([sentAs, asked], [['ada-v2'], 2]);
  });
});

describe('F3: concurrent non-single-flight refreshes starve one call (all same user)', () => {
  it('NEG 12 concurrent calls, each beforeRequest renews ada; async allowHeaders -> every call must be sent', async () => {
    signInAs('ada');
    let k = 0;
    setHandler({
      beforeRequest: async () => { await tick(1 + (k % 4)); signInAs('ada-v' + ++k); },
      allowHeaders: async (u, m, c) => { await tick(3); return sameUser(u, m, c); },
    });
    const sentAs = server([]);
    const results = await Promise.all(Array.from({ length: 12 }, () => proxy().call('pkg', 'm').then(() => 'ok', (e) => e.message)));
    const refused = results.filter((r) => r !== 'ok').length;
    assert.equal(refused, 0, `refused ${refused}/12 same-user calls: ${JSON.stringify(results)}`);
  });
  it('CTRL same, sync allowHeaders -> all sent', async () => {
    signInAs('ada');
    let k = 0;
    setHandler({
      beforeRequest: async () => { await tick(1 + (k % 4)); signInAs('ada-v' + ++k); },
      allowHeaders: sameUser,
    });
    server([]);
    const results = await Promise.all(Array.from({ length: 12 }, () => proxy().call('pkg', 'm').then(() => 'ok', (e) => e.message)));
    assert.deepEqual(results, Array(12).fill('ok'));
  });
});

describe('H1: same tick between the last header read and buildInit; init is a snapshot', () => {
  it('NEG sign-in queued right as allowHeaders resolves (microtask + sync inside thenable) -> never sent as bob', async () => {
    signInAs('ada');
    setHandler({
      beforeRequest: () => signInAs('ada-v2'),
      allowHeaders: (u, m, c) => ({ then(res) { res(sameUser(u, m, c)); queueMicrotask(() => signInAs('bob')); } }),
    });
    const sentAs = server([200]);
    await proxy().call('pkg', 'm').catch(() => {});
    assert.ok(!sentAs.includes('bob'), JSON.stringify(sentAs));
  });
  it('NEG bob signs in between allowedRequest resolving and fetch reading init -> init still the approved ada-v2', async () => {
    signInAs('ada');
    setHandler({ beforeRequest: () => signInAs('ada-v2'), allowHeaders: sameUser });
    let sent;
    globalThis.fetch = async (url, init) => { sent = init.headers.Authorization; return new Response('{}'); };
    const p = proxy().call('pkg', 'm');
    // flood microtasks to land at every possible point
    for (let i = 0; i < 20; i++) await Promise.resolve();
    signInAs('bob');
    await p;
    assert.equal(sent, 'Bearer ada-v2');
  });
  it('CTRL no change -> sent as ada, allowHeaders asked once', async () => {
    signInAs('ada');
    let asked = 0;
    setHandler({ allowHeaders: () => (asked++, true) });
    const sentAs = server([200]);
    await proxy().call('pkg', 'm');
    assert.deepEqual([sentAs, asked], [['ada'], 1]);
  });
});

describe('H2: in-flight baseline is first.sent (the approved, sent headers), not made', () => {
  it('NEG beforeRequest renews ada->ada-v2, 401 with no change: not auto-resent, onUnauthorized decides (false)', async () => {
    signInAs('ada');
    let asked = 0;
    setHandler({ beforeRequest: () => signInAs('ada-v2'), onUnauthorized: () => (asked++, false), allowHeaders: sameUser });
    const sentAs = server([401, 200]);
    await assert.rejects(proxy().call('pkg', 'm'));
    assert.deepEqual([sentAs, asked], [['ada-v2'], 1]);
  });
  it('CTRL in-flight renew ada-v2 -> ada-v3: auto-resent as ada-v3', async () => {
    signInAs('ada');
    setHandler({ beforeRequest: () => signInAs('ada-v2'), allowHeaders: sameUser });
    const sentAs = server([401, 200], { 0: () => signInAs('ada-v3') });
    await proxy().call('pkg', 'm');
    assert.deepEqual(sentAs, ['ada-v2', 'ada-v3']);
  });
});

describe('H3: a real server 401 with statusText "Session changed" is not mistaken for not-sent', () => {
  it('NEG server answers 401 "Session changed" -> action fires', async () => {
    signInAs('ada');
    setHandler({ allowHeaders: sameUser });
    const fired = countAction();
    globalThis.fetch = async () => new Response(null, { status: 401, statusText: 'Session changed' });
    console.warn = () => {};
    await assert.rejects(proxy().call('pkg', 'm'));
    assert.equal(fired.n, 1);
  });
  it('NEG callCustomShapeMethod refused -> no action; CTRL genuine 401 -> action', async () => {
    signInAs('ada');
    setHandler({ beforeRequest: () => tick(), allowHeaders: sameUser, onUnauthorized: () => false });
    const fired = countAction();
    const Shp = class Foo {}; Shp.packageName = 'pkg'; Shp.shape = { id: 'x' };
    server([401]);
    const p = proxy().callCustomShapeMethod(Shp, 'POST', 'm', '{}');
    signInAs('bob');
    await assert.rejects(p, /Session changed/);
    assert.equal(fired.n, 0);
    signInAs('ada');
    server([401]);
    await assert.rejects(proxy().callCustomShapeMethod(Shp, 'POST', 'm', '{}'));
    assert.equal(fired.n, 1);
  });
});
