// Review of allowHeaders: races between the check and the send, every caller, edge cases.
// Red-team probes for allowHeaders (079ee95). Run: node --test test/redteam/
// LIB=<abs path to lib/esm> to run against another build (e.g. main) for classification.
import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

process.env.SITE_ROOT ??= 'http://example.test';
const LIB = new URL('../lib/esm/', import.meta.url).href;
const { LincdServerProxy } = await import(LIB + 'utils/LincdServerProxy.js');
const { Server } = await import(LIB + 'utils/Server.js');

const originalFetch = globalThis.fetch;
const originalWarn = console.warn;
afterEach(() => {
  globalThis.fetch = originalFetch;
  console.warn = originalWarn;
  LincdServerProxy.setAuthHandler(null);
  LincdServerProxy.removeDefaultHeaders('Authorization', 'Accept-Language');
  LincdServerProxy.actionHandlers.delete(LincdServerProxy.UNAUTHENTICATED_ACTION);
});
const signInAs = (who) => LincdServerProxy.addDefaultHeaders({ Authorization: `Bearer ${who}` });
const signOut = () => LincdServerProxy.removeDefaultHeaders('Authorization');
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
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
const userOf = (h) => h.Authorization?.replace(/^Bearer /, '').replace(/-v\d+$/, '') ?? null;
const proxy = () => new LincdServerProxy('http://example.test');

describe('RT1 TOCTOU: async allowHeaders approves a snapshot, the request is built from live headers', () => {
  it('NEG first send: bob signs in while allowHeaders (async) is deciding on ada-v2 -> must not go out as bob', async () => {
    signInAs('ada');
    const asked = [];
    LincdServerProxy.setAuthHandler({
      beforeRequest: () => signInAs('ada-v2'),
      allowHeaders: async (u, made, current) => {
        asked.push([userOf(made), userOf(current)]);
        await tick();
        return userOf(made) === userOf(current);
      },
    });
    const sentAs = server([200]);
    const p = Server.call('pkg', 'm');
    await tick(1); signInAs('bob'); // lands during the async check
    await p.catch(() => {});
    // asked again once the headers changed during the check, and refused
    assert.deepEqual(asked, [['ada', 'ada'], ['ada', 'bob']]);
    assert.deepEqual(sentAs, []);
  });
  it('CTRL first send: no switch during the check -> sent as ada-v2', async () => {
    signInAs('ada');
    LincdServerProxy.setAuthHandler({
      beforeRequest: () => signInAs('ada-v2'),
      allowHeaders: async (u, made, current) => { await tick(); return userOf(made) === userOf(current); },
    });
    const sentAs = server([200]);
    assert.deepEqual(await Server.call('pkg', 'm'), { ok: 1 });
    assert.deepEqual(sentAs, ['ada-v2']);
  });
  it('NEG 401 resend: bob signs in while allowHeaders (async) decides the resend -> must not be resent as bob', async () => {
    signInAs('ada');
    LincdServerProxy.setAuthHandler({
      onUnauthorized: () => { signInAs('ada-v2'); return true; },
      allowHeaders: async (u, made, current) => { await tick(); return userOf(made) === userOf(current); },
    });
    const sentAs = server([401, 200]);
    const p = Server.call('pkg', 'm');
    await tick(1); await tick(1); signInAs('bob');
    await p.catch(() => {});
    assert.ok(!sentAs.slice(1).includes('bob'), `sent as ${JSON.stringify(sentAs)}`);
  });
  it('CTRL 401 resend: refreshed same user -> resent as ada-v2', async () => {
    signInAs('ada');
    LincdServerProxy.setAuthHandler({
      onUnauthorized: () => { signInAs('ada-v2'); return true; },
      allowHeaders: async (u, made, current) => { await tick(); return userOf(made) === userOf(current); },
    });
    const sentAs = server([401, 200]);
    assert.deepEqual(await Server.call('pkg', 'm'), { ok: 1 });
    assert.deepEqual(sentAs, ['ada', 'ada-v2']);
  });
});

describe('RT2 microtask gap: headers unchanged at the check are not re-read at send', () => {
  it('NEG: a sign-in continuation queued as a microtask during the check -> never sent as bob', async () => {
    signInAs('ada');
    const asked = [];
    LincdServerProxy.setAuthHandler({
      // a no-op refresh that does not change headers (token still fresh)
      beforeRequest: () => { queueMicrotask(() => queueMicrotask(() => signInAs('bob'))); },
      allowHeaders: (u, made, current) => { asked.push(userOf(current)); return userOf(made) === userOf(current); },
    });
    const sentAs = server([200]);
    await Server.call('pkg', 'm').catch(() => {});
    assert.ok(!sentAs.includes('bob'), `sent as ${JSON.stringify(sentAs)}, asked ${JSON.stringify(asked)}`);
  });
  it('CTRL: no sign-in -> sent as ada, asked once', async () => {
    signInAs('ada');
    const asked = [];
    LincdServerProxy.setAuthHandler({
      beforeRequest: () => {},
      allowHeaders: (u, made, current) => { asked.push(1); return true; },
    });
    const sentAs = server([200]);
    await Server.call('pkg', 'm');
    assert.deepEqual([sentAs, asked], [['ada'], [1]]);
  });
});

describe('RT3 made is captured synchronously at Server.call', () => {
  it('NEG: bob signs in synchronously right after Server.call(ada) -> refused, not sent', async () => {
    signInAs('ada');
    LincdServerProxy.setAuthHandler({
      beforeRequest: async () => {},
      allowHeaders: (u, made, current) => userOf(made) === userOf(current),
    });
    const sentAs = server([200]);
    const p = Server.call({ method: 'm', rejectOnError: true }.method ? 'pkg' : 'pkg', { method: 'm', rejectOnError: true });
    signInAs('bob');
    await assert.rejects(p, (e) => e.status === 401 && /Session changed/.test(e.message));
    assert.deepEqual(sentAs, []);
  });
  it('CTRL: no switch -> sent as ada', async () => {
    signInAs('ada');
    LincdServerProxy.setAuthHandler({ beforeRequest: async () => {}, allowHeaders: (u, made, current) => userOf(made) === userOf(current) });
    const sentAs = server([200]);
    assert.deepEqual(await Server.call('pkg', { method: 'm', rejectOnError: true }), { ok: 1 });
    assert.deepEqual(sentAs, ['ada']);
  });
});

describe('RT4 not-sent 401 through each caller', () => {
  const refuse = () => {
    signInAs('ada');
    LincdServerProxy.setAuthHandler({ beforeRequest: () => signInAs('bob'), allowHeaders: (u, m, c) => userOf(m) === userOf(c) });
  };
  it('fetchBackend default: rejects "Not authenticated: 401 Session changed" without the unauthenticated action', async () => {
    refuse(); const sentAs = server([200]); let fired = 0;
    LincdServerProxy.registerActionHandler(LincdServerProxy.UNAUTHENTICATED_ACTION, () => fired++);
    await assert.rejects(Server.call('pkg', 'm'), /Not authenticated: 401 Session changed/);
    // a request that never left says nothing about whether anyone is signed in
    assert.deepEqual([sentAs, fired], [[], 0]);
  });
  it('fetchBackend rejectOnError: ServerCallError 401 Session changed', async () => {
    refuse(); server([200]);
    await assert.rejects(Server.call('pkg', { method: 'm', rejectOnError: true }), (e) => e.status === 401 && e.message === 'Session changed');
  });
  it('customPost: rejects, not sent', async () => {
    refuse(); const sentAs = server([200]);
    await assert.rejects(Server.customPost('/x', 1), /401 Session changed/);
    assert.deepEqual(sentAs, []);
  });
  it('callCustomShapeMethod: rejects, not sent', async () => {
    refuse(); const sentAs = server([200]);
    const shape = { name: 'S', shape: { id: 'https://data.lincd.org/module/pkg/shape/s' }, packageName: 'pkg' };
    await assert.rejects(proxy().callCustomShapeMethod(shape, 'POST', 'm', 'b'), /Session changed/);
    assert.deepEqual(sentAs, []);
  });
  it('CTRL callCustomShapeMethod same user -> sent', async () => {
    signInAs('ada');
    LincdServerProxy.setAuthHandler({ beforeRequest: () => signInAs('ada-v2'), allowHeaders: (u, m, c) => userOf(m) === userOf(c) });
    const sentAs = server([200]);
    const shape = { name: 'S', shape: { id: 'https://data.lincd.org/module/pkg/shape/s' }, packageName: 'pkg' };
    assert.deepEqual(await proxy().callCustomShapeMethod(shape, 'POST', 'm', 'b'), { ok: 1 });
    assert.deepEqual(sentAs, ['ada-v2']);
  });
});

describe('RT5 allowHeaders fail-open/closed edges', () => {
  it('NEG-ish: an async allowHeaders that forgets to return (undefined) is refused', async () => {
    signInAs('ada');
    LincdServerProxy.setAuthHandler({ beforeRequest: () => signInAs('bob'), allowHeaders: async (u, m, c) => { if (userOf(m) === userOf(c)) return true; } });
    const sentAs = server([200]);
    await Server.call('pkg', 'm').catch(() => {});
    assert.deepEqual(sentAs, []); // only an explicit true lets a request out
  });
  it('throwing allowHeaders refuses (fail closed)', async () => {
    signInAs('ada');
    LincdServerProxy.setAuthHandler({ beforeRequest: () => signInAs('bob'), allowHeaders: () => { throw new Error('x'); } });
    const sentAs = server([200]);
    await assert.rejects(Server.call('pkg', 'm'));
    assert.deepEqual(sentAs, []);
  });
  it('beforeRequest switches user then throws -> still refused', async () => {
    signInAs('ada');
    LincdServerProxy.setAuthHandler({ beforeRequest: () => { signInAs('bob'); throw new Error('x'); }, allowHeaders: (u, m, c) => userOf(m) === userOf(c) });
    const sentAs = server([200]);
    await assert.rejects(Server.call('pkg', 'm'));
    assert.deepEqual(sentAs, []);
  });
  it('sign-out (header removed) asks and refuses; header set to undefined also asks', async () => {
    signInAs('ada');
    const asked = [];
    LincdServerProxy.setAuthHandler({ beforeRequest: () => signOut(), allowHeaders: (u, m, c) => { asked.push(userOf(c)); return userOf(m) === userOf(c); } });
    const sentAs = server([200]);
    await assert.rejects(Server.call('pkg', 'm'));
    assert.deepEqual([sentAs, asked], [[], [null]]);
  });
  it('CTRL: non-auth header change (Accept-Language) asks, same user allowed', async () => {
    signInAs('ada');
    const asked = [];
    LincdServerProxy.setAuthHandler({ beforeRequest: () => LincdServerProxy.addDefaultHeaders({ 'Accept-Language': 'nl' }), allowHeaders: (u, m, c) => { asked.push(c['Accept-Language']); return userOf(m) === userOf(c); } });
    const sentAs = server([200]);
    assert.deepEqual(await Server.call('pkg', 'm'), { ok: 1 });
    assert.deepEqual([sentAs, asked], [['ada'], ['nl']]);
  });
  it('made/current are copies: mutating them in allowHeaders does not change what is sent', async () => {
    signInAs('ada');
    LincdServerProxy.setAuthHandler({ beforeRequest: () => signInAs('ada-v2'), allowHeaders: (u, m, c) => { c.Authorization = 'Bearer mallory'; return true; } });
    const sentAs = server([200]);
    await Server.call('pkg', 'm');
    assert.deepEqual(sentAs, ['ada-v2']);
  });
});

describe('RT6 retries', () => {
  it('network 503 retry inside fetchWithRetry reuses the checked headers even if bob signs in during backoff', async () => {
    signInAs('ada');
    LincdServerProxy.setAuthHandler({ allowHeaders: (u, m, c) => userOf(m) === userOf(c) });
    const sentAs = server([503, 200], { 0: () => signInAs('bob') });
    assert.deepEqual(await Server.call('pkg', 'm'), { ok: 1 });
    assert.deepEqual(sentAs, ['ada', 'ada']);
  });
  it('onUnauthorized switches back to made headers -> resent as ada, asked before each send', async () => {
    signInAs('ada');
    let asked = 0;
    LincdServerProxy.setAuthHandler({ beforeRequest: () => signInAs('ada-v2'), onUnauthorized: () => { signInAs('ada'); return true; }, allowHeaders: (u, m, c) => { asked++; return userOf(m) === userOf(c); } });
    const sentAs = server([401, 200]);
    assert.deepEqual(await Server.call('pkg', 'm'), { ok: 1 });
    assert.deepEqual([sentAs, asked], [['ada-v2', 'ada'], 2]);
  });
  it('automatic in-flight resend to bob is refused; to ada-v2 allowed', async () => {
    signInAs('ada');
    LincdServerProxy.setAuthHandler({ allowHeaders: (u, m, c) => userOf(m) === userOf(c) });
    let sentAs = server([401, 200], { 0: () => signInAs('bob') });
    await assert.rejects(Server.call('pkg', 'm'));
    assert.deepEqual(sentAs, ['ada']);
    signInAs('ada');
    sentAs = server([401, 200], { 0: () => signInAs('ada-v2') });
    assert.deepEqual(await Server.call('pkg', 'm'), { ok: 1 });
    assert.deepEqual(sentAs, ['ada', 'ada-v2']);
  });
});
