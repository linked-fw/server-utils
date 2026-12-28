// Runs against the build output: `npm run build && npm test`.
// The rule asked is that of the store `LinkedStorage` runs the query on, also for a shape that is only
// data, as every shape of a catalog is.
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Shape } from '@_linked/core/shapes/Shape';
import { literalProperty, objectProperty } from '@_linked/core/shapes/SHACL';
import { linkedPackage } from '@_linked/core/utils/Package';
import { getNodeShape, registerNodeShape } from '@_linked/core/utils/ShapeClass';
import { ShapeCatalog } from '@_linked/core/utils/ShapeCatalog';
import { LinkedStorage } from '@_linked/core/utils/LinkedStorage';
import { fromJSON } from '@_linked/core/queries/fromJSON';
import { lower } from '@_linked/core/queries/lower';
import { checkQueryAccess, storeForGraphQuery, withAccess } from '../lib/esm/utils/QueryAccess.js';
import { runWithCallContext } from '../lib/esm/utils/CallContext.js';

const NS = 'http://ex/routing/';
const { linkedShape } = linkedPackage('qa-routing');
function shape(name, Base, props) {
  const Class = { [name]: class extends Base {} }[name];
  Class.targetClass = { id: NS + name };
  for (const [key, decorate] of Object.entries(props)) {
    Object.defineProperty(Class.prototype, key, { get: () => null, configurable: true });
    decorate(Class.prototype, key, Object.getOwnPropertyDescriptor(Class.prototype, key));
  }
  linkedShape(Class);
  return Class;
}
const Named = shape('Named', Shape, { name: literalProperty({ path: { id: NS + 'name' }, maxCount: 1 }) });
const Vault = shape('Vault', Named, { token: literalProperty({ path: { id: NS + 'token' }, maxCount: 1 }) });
const Person = shape('Person', Named, { vault: objectProperty({ path: { id: NS + 'vault' }, shape: Vault, maxCount: 1 }) });
// data only: extend the protected shape, directly and through another one
const data = (name, parent, extra = {}) => {
  registerNodeShape({ id: NS + 'shape/' + name, label: name, extends: { id: parent }, propertyShapes: [], ...extra });
  return NS + 'shape/' + name;
};
const SubVault = data('SubVault', Vault.shape.id, { targetClass: { id: NS + 'SubVault' } });
const SubSubVault = data('SubSubVault', SubVault);
const Friend = data('Friend', Person.shape.id);

/** Keeps which store a query was run on. */
let ran;
const store = (name) => {
  const run = async () => ((ran = name), null);
  return { name, supports: ['ask'], readQuery: run, createQuery: run, updateQuery: run, deleteQuery: run, graphQuery: run };
};
const warn = console.warn;
before(() => (console.warn = () => {}));
after(() => (console.warn = warn));
beforeEach(() => {
  LinkedStorage.setDefaultDataset(store('default'));
  LinkedStorage.setDatasetForShapes(withAccess(store('vault'), { read: 'none', write: 'none' }), Vault);
});

const signedIn = { kind: 'http', request: { linkedAuth: { userAccount: { id: 'http://ex/me' } } }, response: {} };
async function statusOf(json, { operation = 'select', catalog } = {}) {
  const ir = lower(fromJSON({ v: '1.11', ...json }, { catalog }));
  try {
    await runWithCallContext(signedIn, () => checkQueryAccess({ operation, query: json, ir, mode: 'enforce' }));
    return 'ok';
  } catch (e) {
    return e?.status ?? e;
  }
}
async function storeThatRuns(json, { operation = 'select', catalog } = {}) {
  ran = undefined;
  const method = { select: 'readQuery', create: 'createQuery', update: 'updateQuery', delete: 'deleteQuery' }[operation];
  await LinkedStorage[method](fromJSON({ v: '1.11', ...json }, { catalog }));
  return ran;
}
const queries = (id) => [
  [{ shape: id, fields: ['name'] }],
  [{ op: 'create', shape: id, data: { name: 'x' } }, 'create'],
  [{ op: 'update', shape: id, mode: 'for', targetId: NS + 'a', data: { name: 'x' } }, 'update'],
  [{ op: 'update', shape: id, mode: 'forAll', data: { name: 'x' } }, 'update'],
  [{ op: 'delete', shape: id, mode: 'ids', ids: [NS + 'a'] }, 'delete'],
  [{ op: 'delete', shape: id, mode: 'all' }, 'delete'],
];

describe('the rule is that of the store that runs the query', () => {
  for (const [name, id] of Object.entries({ Vault: Vault.shape.id, SubVault, SubSubVault })) {
    it(`${name}: refused`, async () => {
      for (const [json, operation] of queries(id)) {
        assert.equal(await storeThatRuns(json, { operation }), 'vault');
        assert.equal(await statusOf(json, { operation }), 403, JSON.stringify(json));
      }
    });
  }

  it('a data shape that extends an open one passes', async () => {
    const json = { shape: Friend, fields: ['name'] };
    assert.equal(await storeThatRuns(json), 'default');
    assert.equal(await statusOf(json), 'ok');
  });

  it('the shapes of a catalog, which are all data', async () => {
    const ids = [Named, Vault, Person].map((Class) => Class.shape.id);
    const catalog = ShapeCatalog.from([
      ...ids.map((id) => getNodeShape({ id })),
      // only this catalog has it
      { id: NS + 'shape/Safe', label: 'Safe', targetClass: { id: NS + 'Safe' }, extends: { id: Vault.shape.id }, propertyShapes: [] },
    ]);
    for (const id of [Vault.shape.id, NS + 'shape/Safe']) {
      for (const [json, operation] of queries(id)) {
        assert.equal(await storeThatRuns(json, { operation, catalog }), 'vault');
        assert.equal(await statusOf(json, { operation, catalog }), 403, JSON.stringify(json));
      }
    }
    assert.equal(await statusOf({ shape: Person.shape.id, fields: ['vault.name'] }, { catalog }), 403);
    assert.equal(await statusOf({ shape: Person.shape.id, fields: ['name'] }, { catalog }), 'ok');
  });

  it('a graph query', async () => {
    const recordClass = NS + 'Vault';
    const query = { kind: 'graph_drop', graph: NS + 'g', recordClass };
    const status = (q) =>
      runWithCallContext(signedIn, () => checkQueryAccess({ operation: 'graph', query: q, ir: q, mode: 'enforce' })).then(
        () => 'ok',
        (e) => e.status
      );
    for (const cls of [recordClass, NS + 'SubVault', NS + 'Person', NS + 'nothing']) {
      ran = undefined;
      await LinkedStorage.graphQuery({ ...query, recordClass: cls }).catch(() => {});
      assert.equal(storeForGraphQuery(cls).name, ran, cls);
    }
    withAccess(storeForGraphQuery(recordClass), { graph: () => true });
    assert.equal(await status(query), 'ok');
    assert.equal(await status({ ...query, recordClass: NS + 'Person' }), 403);
  });
});
