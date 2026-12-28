/**
 * Who may run which query through the generic query plane.
 *
 * INTERIM ACCESS MODEL. This needs to be revised and rethought from the ground
 * up. Rules attach to whole stores and answer per operation (read or write),
 * which is coarse: a store a caller may write can be written anywhere, and the
 * rule cannot see what the query will match. It replaced the protected-shape
 * registry, query authorizers and protected-node probe because it is simpler to
 * declare and to reason about, not because it is the model we want to keep.
 *
 * The generic plane is the set of server endpoints that run a query the client
 * built (`/call/@_linked/server/*Query` and the `LincdAPI` `/api/*` routes).
 * Queries backend code runs itself (in a provider, through `LinkedStorage`)
 * never pass through here and are not affected by any rule.
 *
 * Rules are declared in the storage config (the app's
 * `linked.backend.storage.js`), on the stores it routes shapes to:
 *
 * ```js
 * const credentials = withAccess(new FusekiStore({endpoint}), {read: 'none', write: 'none'});
 * LinkedStorage.setDatasetForShapes(credentials, Password, RefreshToken);
 * ```
 *
 * - A rule is `'none'` (refused, 403), `'session'` (any signed-in session; 401
 *   without one) or a function that decides (`true` admits, `false` refuses;
 *   it may also throw a `ServerCallError` with its own status).
 * - A store without a rule, or without a rule for the operation, is
 *   `'session'`.
 * - Reads (`select`, `ask`) use `read`; mutations (`create`, `update`,
 *   `delete`) use `write`. What a mutation reads (its condition, and the paths in
 *   its computed values) must also satisfy `read`, as a select of the same would.
 * - A query is mapped to stores through the same shape→store routing
 *   `LinkedStorage` uses to run it: its root shape, every shape it writes, every
 *   shape whose nodes it reads or links to, and the owner of every property it
 *   uses, except where that owner is only the super shape of the shape the node
 *   is known as (an inherited property such as `name`). It must satisfy the rule
 *   of every store it maps to. The mapping runs in the
 *   query's shape catalog, as `LinkedStorage` routes it.
 * - A bulk mutation (`deleteAll`, `deleteWhere`, `update().forAll()` and
 *   `update().where()`) changes every instance of the root shape's class and of
 *   its subclasses (the store infers them). So it also maps to every registered
 *   shape whose class is a subclass of the root's (`subClassesOf`), and must
 *   satisfy each of their stores' rules too. When the root and those sub-shapes
 *   route to more than one store, it is refused (409,
 *   `bulk-mutation-spans-stores: …`) rather than applied to one store only.
 * - Graph queries (operation `graph`: `graph_create`, `graph_replace`,
 *   `graph_patch`, `graph_drop`) change a whole named graph and its registry
 *   record. They have no shape: the target is the graph IRI. The query maps to
 *   the store `LinkedStorage.graphQuery` routes it to (the store of the shape
 *   whose target class is the query's `recordClass`, else the default store),
 *   and that store's `graph` rule decides with the caller, the graph, the kind
 *   and the record class. A store without a `graph` rule refuses them (403):
 *   unlike reads and writes there is no `'session'` default.
 * - Raw SPARQL (`/api/select-raw`) cannot be analysed, so store rules do not
 *   apply to it. The server's `rawQueries` setting decides instead: `'session'`
 *   (the default) runs it for any signed-in session, `'off'` refuses it.
 *
 * Rules live in a `WeakMap` keyed by the store object, held on `globalThis` so
 * duplicate copies of this module share it.
 */
import {
  catalogOf,
  getActiveShapeCatalog,
  getAllNodeShapes,
  getShapesForTargetClass,
  getSuperShapes,
  getRegistryVersion,
  getTargetClassId,
  withShapeCatalog,
} from '@_linked/core/utils/ShapeClass';
import { subClassesOf } from '@_linked/core/ontology/classHierarchy';
import { knownNodeStepOf, matchedShapeOf, NODE_TYPE_PROPERTY_ID } from '@_linked/core/shapes/nodeShapeData';
import { Shape } from '@_linked/core/shapes/Shape';
import { LinkedStorage } from '@_linked/core/utils/LinkedStorage';
import type { IRExpression, IRGraphPattern, IRQuery } from '@_linked/core/queries/IntermediateRepresentation';
import { getCallContext } from './CallContext.js';
import { ServerCallError } from './ServerCallError.js';

export type QueryOperation = 'select' | 'ask' | 'create' | 'update' | 'delete' | 'graph';

/** The kinds of a graph query (operation `graph`), as core's `GraphQuery.kind`. */
export type GraphQueryKind = 'graph_create' | 'graph_replace' | 'graph_patch' | 'graph_drop';

export interface QueryAccessContext {
  /**
   * `select` also for what a mutation reads: its `ir` is then that of the mutation. Graph queries are
   * decided by a store's `graph` rule, never by `read` or `write`.
   */
  operation: Exclude<QueryOperation, 'graph'>;
  /** The query as the client sent it (DSL-JSON or a rehydrated builder), with the contexts the server knows filled in. */
  query: unknown;
  /** The lowered IR of the query. */
  ir: unknown;
  /**
   * Every node shape the query touches: scanned, written, traversed into, or
   * owning a property it uses. For a bulk mutation, also every registered shape
   * whose class is a subclass of the root shape's class.
   */
  shapes: ReadonlySet<string>;
  /** Every property shape the query uses. */
  propertyShapes: ReadonlySet<string>;
  /** The store whose rule is being asked. */
  store: unknown;
  request: any;
  linkedAuth: any;
}

/** `true` admits the query, `false` refuses it (403, or 401 without a session). */
export type AccessFunction = (ctx: QueryAccessContext) => boolean | Promise<boolean>;

export type AccessRule = 'none' | 'session' | AccessFunction;

/** What a store's `graph` rule decides with. */
export interface GraphAccessContext {
  operation: 'graph';
  kind: GraphQueryKind;
  /** The graph IRI the query writes or drops. */
  graph: string;
  /** The class IRI of the graph's registry record (`OntologyGraph`, `DraftGraph`, …). */
  recordClass: string;
  /** The query as the client sent it. */
  query: unknown;
  /** The graph query the server parsed from it (core's `GraphQuery`). */
  ir: unknown;
  /** The store whose rule is being asked. */
  store: unknown;
  /** The caller: the request and its `linkedAuth`, as for read and write rules. */
  request: any;
  linkedAuth: any;
}

/** `true` admits the graph query, `false` refuses it (403, or 401 without a session). */
export type GraphAccessFunction = (ctx: GraphAccessContext) => boolean | Promise<boolean>;

/**
 * Who may run graph queries on a store: `'none'` or a function that decides.
 * There is no `'session'`: a signed-in session alone never writes a graph.
 */
export type GraphAccessRule = 'none' | GraphAccessFunction;

export interface StoreAccess {
  /** `select` and `ask`, and what a mutation reads. Default `'session'`. */
  read?: AccessRule;
  /** `create`, `update` and `delete`. Default `'session'`. */
  write?: AccessRule;
  /** Graph queries (`graph_create`, `graph_replace`, `graph_patch`, `graph_drop`). Default: refused. */
  graph?: GraphAccessRule;
}

/**
 * Who may run raw SPARQL on the generic plane: `'session'` any signed-in
 * session, `'off'` nobody.
 */
export type RawQueriesMode = 'off' | 'session';

const REGISTRY_KEY = Symbol.for('@_linked/server-utils:storeAccess');

function registry(): WeakMap<object, StoreAccess> {
  const g = globalThis as any;
  if (!g[REGISTRY_KEY]) {
    Object.defineProperty(g, REGISTRY_KEY, {
      value: new WeakMap<object, StoreAccess>(),
      enumerable: false,
      configurable: false,
      writable: false,
    });
  }
  return g[REGISTRY_KEY];
}

function assertRule(rule: unknown, name: string): asserts rule is AccessRule | undefined {
  if (rule === undefined || rule === 'none' || rule === 'session' || typeof rule === 'function') return;
  throw new TypeError(
    `withAccess: ${name} must be 'none', 'session' or a function, got ${JSON.stringify(rule)}`
  );
}

/**
 * Declare who may query `store` through the generic query plane, and return
 * the store (so it can wrap the store where the storage config creates it).
 * Declaring again replaces the earlier rule.
 *
 * Two groups of shapes that need different rules need two store objects. They
 * may point at the same dataset, but then a store a caller may write can write
 * the other group's nodes in that dataset too (by id): give a store write
 * access only when everything in its dataset may be written that way.
 */
export function withAccess<T extends object>(store: T, access: StoreAccess): T {
  if (!store || (typeof store !== 'object' && typeof store !== 'function')) {
    throw new TypeError('withAccess: expected a store');
  }
  if (!access || typeof access !== 'object') {
    throw new TypeError('withAccess: expected {read, write, graph}');
  }
  assertRule(access.read, 'read');
  assertRule(access.write, 'write');
  if (access.graph !== undefined && access.graph !== 'none' && typeof access.graph !== 'function') {
    throw new TypeError(`withAccess: graph must be 'none' or a function, got ${JSON.stringify(access.graph)}`);
  }
  registry().set(
    store,
    access.graph === undefined
      ? { read: access.read, write: access.write }
      : { read: access.read, write: access.write, graph: access.graph }
  );
  return store;
}

/** The rule declared for a store with `withAccess`, if any. */
export function getStoreAccess(store: unknown): StoreAccess | undefined {
  if (!store || (typeof store !== 'object' && typeof store !== 'function')) return undefined;
  return registry().get(store as object);
}

/** Property-shape IRI -> {owner node shape, the shapes of its values}. */
type PropertyIndex = Map<string, { owner: string; values: string[] }>;

/** The index of each shape catalog, and of the global registry: each knows shapes the others do not. */
const catalogIndexes = new WeakMap<object, { version: number; index: PropertyIndex }>();
const GLOBAL_REGISTRY = {};

/**
 * The shapes the values of a property are known as: its `shape`, and the shapes of its `class` when
 * the `shape` does not already stand for that class. None when it says neither, or only `Shape`.
 */
function valueShapesOf(ps: any): string[] {
  const values = new Set<string>();
  const valueShape = ps.valueShape?.id;
  if (valueShape && valueShape !== Shape.shape?.id) values.add(valueShape);
  const cls = ps.class?.id;
  const shapeData = valueShape && getAllNodeShapes().get(valueShape);
  if (cls && (!shapeData || getTargetClassId(shapeData) !== cls)) {
    for (const shape of getShapesForTargetClass(cls)) values.add(shape.id);
  }
  return [...values];
}

/** The index of the shapes in reach now: the active catalog's, else the global registry's. */
function getPropertyIndex(): PropertyIndex {
  const key = getActiveShapeCatalog() ?? GLOBAL_REGISTRY;
  const version = getRegistryVersion();
  const held = catalogIndexes.get(key);
  if (held?.version === version) return held.index;
  const index: PropertyIndex = new Map();
  for (const [nodeShapeId, nodeShape] of getAllNodeShapes()) {
    for (const ps of nodeShape?.propertyShapes ?? []) {
      if (!ps?.id) continue;
      index.set(ps.id, {
        owner: ps.parentNodeShape?.id ?? nodeShapeId,
        values: valueShapesOf(ps),
      });
    }
  }
  catalogIndexes.set(key, { version, index });
  return index;
}

export interface QueryTargets {
  /** Every node shape the query touches. */
  shapes: Set<string>;
  /** Node shapes the query writes: the mutation's shape, nested node data, and the owners of written fields. */
  writtenShapes: Set<string>;
  /** Node shapes whose nodes the query scans, matches or links to; not the mere owner of a property. */
  reachedShapes: Set<string>;
  /**
   * Each property read, by its owner and what the node it is read from is known as: one list of
   * shapes per way the query gets to that node, an empty one when nothing says. A cast leaves no
   * other trace.
   */
  propertyReads: { owner: string; nodeShapes: string[][] }[];
  propertyShapes: Set<string>;
  /**
   * The properties no shape in reach has, so nothing says which shapes they touch. Such an id runs
   * as a plain predicate: a caller that decides who may run the query refuses it.
   */
  unknownProperties: Set<string>;
  /**
   * The kinds in the IR this module does not know: a newer core's. Refused too, as what they read
   * is unknown.
   */
  unknownKinds: Set<string>;
}

/**
 * Every kind of node the IR of a select, ask, count or mutation has. The walk reads all of them the
 * same way (every `shape` and `property`, at any depth), and the tests of the access rules run
 * a query with a protected shape through each. Typed against core, so a kind it adds fails the build
 * here until someone has looked at what it reads.
 */
const KNOWN_KINDS: Record<IRQuery['kind'] | IRGraphPattern['kind'] | IRExpression['kind'], true> = {
  select: true,
  ask: true,
  count: true,
  create: true,
  update: true,
  upsert: true,
  update_where: true,
  delete: true,
  delete_all: true,
  delete_where: true,
  delete_shapeless: true,
  shape_scan: true,
  traverse: true,
  join: true,
  optional: true,
  union: true,
  exists: true,
  minus: true,
  literal_expr: true,
  reference_expr: true,
  alias_expr: true,
  property_expr: true,
  binary_expr: true,
  logical_expr: true,
  not_expr: true,
  function_expr: true,
  aggregate_expr: true,
  entity_aggregate_expr: true,
  exists_expr: true,
  in_expr: true,
};

/**
 * Collect the shapes and property shapes an IR touches.
 *
 * Walks the whole IR: every `shape` id is a scanned or written shape, every
 * `property` id a property shape, which is mapped to the shape that owns it and,
 * when it has one, the shape of its values. A cast (`p.friends.as(X).field`)
 * shows up as a property owned by `X`, so it is caught too. The nodes of `X.match(…)`, and a
 * node a path starts at (a query context, or an IRI), hang on a property core makes up, which names
 * the shape they are read as.
 *
 * Reads the shapes of the active shape catalog: call it in the catalog of the query
 * (`withShapeCatalog(catalogOf(ir), …)`), or shapes only that catalog has are missed.
 */
export function collectQueryTargets(ir: unknown): QueryTargets {
  const shapes = new Set<string>();
  const writtenShapes = new Set<string>();
  const reachedShapes = new Set<string>();
  /** Alias -> what each pattern that binds it says its nodes are. */
  const bindings = new Map<string, string[][]>();
  const reads: { owner: string; alias?: string }[] = [];
  const propertyShapes = new Set<string>();
  const unknownProperties = new Set<string>();
  const unknownKinds = new Set<string>();
  const index = getPropertyIndex();
  const seen = new Set<object>();
  const isMutation =
    !!ir &&
    typeof ir === 'object' &&
    typeof (ir as any).kind === 'string' &&
    !['select', 'ask', 'count'].includes((ir as any).kind);

  /** A shape whose nodes the query reads or links to. */
  const reach = (id: string) => {
    shapes.add(id);
    reachedShapes.add(id);
  };
  const bind = (alias: string, nodeShapes: string[]) => {
    const held = bindings.get(alias);
    if (held) held.push(nodeShapes);
    else bindings.set(alias, [nodeShapes]);
  };
  /** Returns the shapes of the property's values. `alias`: the node it is read from. */
  const addProperty = (id: string, written: boolean, alias?: string): string[] => {
    propertyShapes.add(id);
    // a step that follows no link: to the nodes of a shape, or to one node read as that shape
    const start = matchedShapeOf(id) ?? knownNodeStepOf(id)?.shape;
    if (start !== undefined) {
      reach(start);
      return [start];
    }
    const entry = index.get(id);
    if (entry) {
      shapes.add(entry.owner);
      if (written) writtenShapes.add(entry.owner);
      else reads.push({ owner: entry.owner, alias });
      for (const value of entry.values) reach(value);
      return entry.values;
    } else if (id !== NODE_TYPE_PROPERTY_ID) {
      unknownProperties.add(id);
    }
    return [];
  };

  const root = (ir as any)?.root;
  const walk = (node: unknown, innerAlias?: string) => {
    if (!node || typeof node !== 'object') return;
    if (seen.has(node as object)) return;
    seen.add(node as object);
    if (Array.isArray(node)) {
      for (const item of node) walk(item, innerAlias);
      return;
    }
    const obj = node as Record<string, unknown>;
    if (typeof obj.kind === 'string' && !Object.prototype.hasOwnProperty.call(KNOWN_KINDS, obj.kind)) {
      unknownKinds.add(obj.kind);
    }
    // node data of a mutation: {shape, fields: [{property, value}]}
    const isNodeData = isMutation && Array.isArray(obj.fields) && typeof obj.shape === 'string';
    if (typeof obj.shape === 'string') {
      reach(obj.shape);
      if (isNodeData || (obj === ir && isMutation)) writtenShapes.add(obj.shape);
    }
    // A scan elsewhere than the root (a `minus`) says what a node is not: it binds nothing.
    if (obj === root && typeof obj.alias === 'string') bind(obj.alias, [root.shape]);
    if (typeof obj.property === 'string') {
      // a traversal reads from `from` and binds `to`; an expression reads from `sourceAlias`
      const values = addProperty(obj.property, false, (obj.from ?? obj.sourceAlias ?? innerAlias) as string);
      if (typeof obj.to === 'string') bind(obj.to, values);
    }
    for (const key of Object.keys(obj)) {
      if (key === 'fields' && isNodeData) {
        for (const field of obj.fields as any[]) {
          if (field && typeof field.property === 'string') {
            addProperty(field.property, true);
          }
          walk(field?.value);
        }
        continue;
      }
      // the order of a nested select is one of the nodes its traversal binds
      walk(obj[key], key === 'innerOrderBy' ? (obj.to as string) : undefined);
    }
  };
  walk(ir);
  // An alias no pattern binds is the subject of a mutation. Of a read from no alias nothing says
  // what the node is.
  const subject = [[root?.shape ?? (ir as any)?.shape].filter((id) => typeof id === 'string')];
  const propertyReads = reads.map(({ owner, alias }) => ({
    owner,
    nodeShapes: alias === undefined ? [[]] : (bindings.get(alias) ?? subject),
  }));
  return { shapes, writtenShapes, reachedShapes, propertyReads, propertyShapes, unknownProperties, unknownKinds };
}

/**
 * Ids the client chose for nodes a mutation writes as node data (`{__id, ...}`):
 * the created node, and nested node data in a create or an update. The server
 * assigns those ids; a client-chosen one could address an existing node.
 */
export function collectClientIds(ir: any): string[] {
  const ids = new Set<string>();
  if (!ir || typeof ir !== 'object') return [];
  const seen = new Set<object>();

  const walkValue = (value: unknown) => {
    if (!value || typeof value !== 'object') return;
    if (seen.has(value as object)) return;
    seen.add(value as object);
    if (Array.isArray(value)) {
      for (const item of value) walkValue(item);
      return;
    }
    const obj = value as Record<string, any>;
    if (Array.isArray(obj.fields) && typeof obj.shape === 'string') {
      walkNodeData(obj);
      return;
    }
    for (const key of Object.keys(obj)) walkValue(obj[key]);
  };

  const walkNodeData = (data: any) => {
    if (!data || typeof data !== 'object') return;
    if (typeof data.id === 'string' && data.id) ids.add(data.id);
    for (const field of Array.isArray(data.fields) ? data.fields : []) {
      walkValue(field?.value);
    }
  };

  switch (ir.kind) {
    case 'create':
      walkNodeData(ir.data);
      break;
    case 'update':
    case 'upsert':
    case 'update_where':
      // the target of an update is named by id; only nested node data counts
      walkNodeData({ ...ir.data, id: undefined });
      break;
  }
  return [...ids];
}

const warnedQueryAccess = new Set<string>();

function warnOnce(key: string, message: string) {
  if (warnedQueryAccess.has(key)) return;
  warnedQueryAccess.add(key);
  console.warn(message);
}

/** The IR kinds each generic-plane operation may carry. */
const KINDS_BY_OPERATION: Record<QueryOperation, ReadonlySet<string>> = {
  select: new Set(['select', 'count']),
  ask: new Set(['ask']),
  create: new Set(['create']),
  update: new Set(['update', 'upsert', 'update_where']),
  delete: new Set(['delete', 'delete_all', 'delete_where']),
  graph: new Set<GraphQueryKind>(['graph_create', 'graph_replace', 'graph_patch', 'graph_drop']),
};

const MUTATIONS: ReadonlySet<QueryOperation> = new Set(['create', 'update', 'delete']);

/** IR kinds that change every instance of a class (and so of its subclasses), not named nodes. */
const BULK_MUTATIONS: ReadonlySet<string> = new Set(['delete_all', 'delete_where', 'update_where']);

/**
 * The store that runs a query of a node shape, in the active shape catalog. Core is asked rather than
 * followed: a rule of another store than that one protects nothing.
 */
function storeForShape(shapeId: string): unknown {
  return LinkedStorage.getDatasetForShape(shapeId);
}

/**
 * The store `LinkedStorage.graphQuery` routes a graph query to: the store of
 * the first shape whose target class is `recordClass` (a pin of a super shape
 * covers it), else the default store. Resolved in the active shape catalog,
 * as `LinkedStorage.graphQuery` resolves it, so the server must check and run a
 * graph query in the same scope (outside any catalog, as it checks every query).
 */
export function storeForGraphQuery(recordClass: string): unknown {
  return LinkedStorage.getDatasetForRecordClass(recordClass);
}

function superShapeIds(shapeId: string): string[] {
  try {
    return (getSuperShapes(shapeId) ?? []).map((s: any) => s?.id).filter(Boolean);
  } catch {
    return [];
  }
}

/**
 * The shapes whose stores decide a query: the root, every written shape, every shape whose nodes it
 * reads or links to, and the owner of every property it reads from a node that is not known as that
 * shape or one below it (else the owner only lends an inherited property, and the node's own shape
 * decides).
 */
export function deciderShapes(ir: any, targets: Pick<QueryTargets, 'shapes' | 'writtenShapes' | 'reachedShapes' | 'propertyReads'>): Set<string> {
  const ancestors = new Set<string>();
  for (const shape of targets.shapes) {
    for (const id of superShapeIds(shape)) ancestors.add(id);
  }
  const deciders = new Set<string>();
  const root = ir?.root?.shape ?? ir?.shape;
  if (typeof root === 'string') deciders.add(root);
  for (const shape of targets.writtenShapes) deciders.add(shape);
  for (const shape of targets.reachedShapes) deciders.add(shape);
  for (const { owner, nodeShapes } of targets.propertyReads) {
    if (owner === Shape.shape?.id) continue;
    const inherited = nodeShapes.every((known) =>
      known.some((shape) => shape === owner || superShapeIds(shape).includes(owner))
    );
    if (!inherited) deciders.add(owner);
  }
  for (const shape of targets.shapes) {
    if (!ancestors.has(shape)) deciders.add(shape);
  }
  return deciders;
}

/**
 * The registered shapes a bulk mutation rooted at `rootShape` reaches: the root
 * and every shape whose target class is the root's class or a subclass of it.
 * Resolve in the query's shape catalog. Empty for a root without a target class.
 */
export function bulkSubShapes(rootShape: string): Set<string> {
  const shapes = new Set<string>();
  const rootShapeData = getAllNodeShapes().get(rootShape);
  const rootClass = rootShapeData ? getTargetClassId(rootShapeData) : undefined;
  if (!rootClass) return shapes;
  const classes = subClassesOf(rootClass);
  for (const [id, shape] of getAllNodeShapes()) {
    const cls = getTargetClassId(shape);
    if (cls && classes.has(cls)) shapes.add(id);
  }
  shapes.add(rootShape);
  return shapes;
}

/**
 * What a mutation reads, its condition and the expressions among its values, as a select of its
 * shape that reads the same; undefined for one that only writes.
 */
function readsOfMutation(ir: any): object | undefined {
  const values: object[] = [];
  const find = (value: unknown): void => {
    if (!value || typeof value !== 'object') return;
    if (typeof (value as { kind?: unknown }).kind === 'string') values.push(value);
    else Object.values(value).forEach(find);
  };
  find(ir.data);
  const patterns = [...(ir.wherePatterns ?? []), ...(ir.traversalPatterns ?? [])];
  if (!ir.where && !values.length && !patterns.length) return undefined;
  return { kind: 'select', root: { kind: 'shape_scan', shape: ir.shape }, patterns, where: ir.where, projection: values };
}

export interface CheckQueryAccessOptions {
  operation: QueryOperation;
  query: unknown;
  /**
   * The lowered IR. `undefined` when the query could not be analysed: refused
   * (400), unless `raw` is set.
   */
  ir: unknown;
  /** A raw SPARQL query (`query` is its text); see `rawQueries`. */
  raw?: boolean;
  /**
   * Who may run a raw query: `'session'` (the default) any signed-in session,
   * `'off'` nobody. The server passes its `rawQueries` setting.
   */
  rawQueries?: RawQueriesMode;
  /**
   * `'warn'` only logs an anonymous read that no declared rule covers (the
   * implicit `'session'` default); `'enforce'` refuses it. Declared rules and
   * mutations are enforced in both modes.
   */
  mode: 'warn' | 'enforce';
  /** Used in log lines. */
  endpoint?: string;
}

/** The members of a lowered query that hold one of a few words or a whole number, at any depth. */
const FIXED_VALUES: Record<string, (value: unknown) => boolean> = {
  direction: (value) => value === 'ASC' || value === 'DESC',
  operator: (value) => typeof value === 'string' && OPERATORS.has(value),
  limit: isWholeNumber,
  offset: isWholeNumber,
  innerLimit: isWholeNumber,
  innerOffset: isWholeNumber,
};
const OPERATORS = new Set(['=', '!=', '<', '<=', '>', '>=', '+', '-', '*', '/', 'and', 'or']);

function isWholeNumber(value: unknown): boolean {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}

/** The first member of a lowered query that {@link FIXED_VALUES} does not allow, if any. */
function malformedMember(ir: unknown): string | undefined {
  const seen = new Set<object>();
  const stack: unknown[] = [ir];
  while (stack.length) {
    const node = stack.pop();
    if (!node || typeof node !== 'object' || seen.has(node)) continue;
    seen.add(node);
    for (const [key, value] of Object.entries(node)) {
      const allowed = Object.prototype.hasOwnProperty.call(FIXED_VALUES, key) ? FIXED_VALUES[key] : undefined;
      if (allowed && value !== undefined && !allowed(value)) return key;
      stack.push(value);
    }
  }
  return undefined;
}

function refuse(status: number, message: string, log?: string): never {
  if (log) console.warn(log);
  throw new ServerCallError(status, message);
}

/**
 * Apply the store rules to a query about to run on the generic plane.
 *
 * Whoever calls, and whatever the rules say, a query with a direction, limit, offset or operator that
 * is none is refused (400).
 *
 * Beyond that only a call with an HTTP context is checked; system work and
 * backend-to-backend calls made outside a request are trusted. (The server
 * enters an HTTP context for every request it receives.) Order:
 *
 * 1. the operation must match the query's kind (400 otherwise);
 * 2. raw SPARQL → refused (403) when `rawQueries` is `'off'`; otherwise it
 *    needs a session (401 without one, in every mode), and nothing below
 *    applies;
 * 3. a query that could not be analysed → 400;
 *    a graph query: the `graph` rule of the store it routes to (a store without
 *    one → 403), and nothing below applies;
 * 4. a property no shape in the query's catalog has, or a kind of pattern or
 *    expression this version does not know → 403 (401 without a session):
 *    nothing says which shapes, and so which stores, it touches;
 * 5. the rule of every store the query maps to (see the module comment); for a
 *    mutation also the `read` rule of every store it reads from;
 * 6. a bulk mutation whose root and sub-shapes route to more than one store
 *    → 409 (`bulk-mutation-spans-stores: …`);
 * 7. a mutation that chooses the ids of new nodes → 403.
 */
export async function checkQueryAccess(o: CheckQueryAccessOptions): Promise<void> {
  const malformed = o.raw ? undefined : malformedMember(o.ir);
  if (malformed) {
    refuse(400, 'Invalid query', `[linked] refused ${o.endpoint ?? o.operation}: its ${malformed} is not valid`);
  }
  const ctx = getCallContext();
  if (!ctx || ctx.kind !== 'http') return;
  const request = ctx.request;
  const linkedAuth = request?.linkedAuth;
  const hasSession = !!linkedAuth?.userAccount;
  const endpoint = o.endpoint ?? o.operation;
  const isMutation = MUTATIONS.has(o.operation);

  if (!o.raw && o.ir !== undefined) {
    const kind = (o.ir as any)?.kind;
    if (!KINDS_BY_OPERATION[o.operation]?.has(kind)) {
      refuse(
        400,
        'Query kind does not match the endpoint',
        `[linked] refused ${endpoint}: it carries a ${JSON.stringify(String(kind)).slice(0, 40)} query`
      );
    }
  }

  if (o.raw) {
    // anything but 'session' (a typo included) refuses
    if ((o.rawQueries ?? 'session') !== 'session') {
      warnOnce(
        'raw:' + endpoint,
        `[linked] refused ${endpoint}: raw SPARQL is turned off (rawQueries: 'off').`
      );
      refuse(403, 'Query not permitted');
    }
    if (!hasSession) {
      refuse(401, 'Authentication required');
    }
    return;
  }

  if (o.ir === undefined) {
    if (!hasSession) refuse(401, 'Authentication required');
    refuse(400, 'Query could not be analysed');
  }

  if (o.operation === 'graph') {
    await checkGraphAccess(o, request, linkedAuth, hasSession, endpoint);
    return;
  }

  const ir = o.ir as any;
  const bulkRoot = BULK_MUTATIONS.has(ir?.kind) && typeof ir?.shape === 'string' ? (ir.shape as string) : undefined;
  // Touched shapes, sub-shapes and stores are resolved in the catalog the query was
  // lowered in, as LinkedStorage resolves the store that runs it: a shape that
  // exists only as data in that catalog is unknown to the global registry.
  const { targets, stores, subShapes, bulkStores, reads } = withShapeCatalog(catalogOf(ir), () => {
    const targets = collectQueryTargets(ir);
    const deciders = deciderShapes(ir, targets);
    // added after the ancestor filter, which would otherwise drop the root as
    // the super shape of its own sub-shapes
    const subShapes = bulkRoot ? bulkSubShapes(bulkRoot) : new Set<string>();
    for (const shape of subShapes) deciders.add(shape);
    const stores = new Map<unknown, string>();
    for (const shape of deciders) {
      const store = storeForShape(shape);
      if (!stores.has(store)) stores.set(store, shape);
    }
    // the stores the bulk mutation itself changes, with the shapes routed to each
    const bulkStores = new Map<unknown, string[]>();
    for (const shape of subShapes) {
      const store = storeForShape(shape);
      const group = bulkStores.get(store);
      if (group) group.push(shape);
      else bulkStores.set(store, [shape]);
    }
    const read = isMutation ? readsOfMutation(ir) : undefined;
    const readTargets = read && collectQueryTargets(read);
    const reads = readTargets && {
      targets: readTargets,
      stores: new Map([...deciderShapes(read, readTargets)].map((shape) => [storeForShape(shape), shape])),
    };
    return { targets, stores, subShapes, bulkStores, reads };
  });
  if (targets.unknownKinds.size) {
    if (!hasSession) refuse(401, 'Authentication required');
    refuse(
      403,
      'Query not permitted',
      `[linked] refused ${endpoint}: nothing says which shapes ${[...targets.unknownKinds].sort().join(', ')} reads, so its access cannot be checked`
    );
  }
  if (targets.unknownProperties.size) {
    if (!hasSession) refuse(401, 'Authentication required');
    refuse(
      403,
      'Query not permitted',
      `[linked] refused ${endpoint}: no shape has the property ${[...targets.unknownProperties].sort().join(', ')}, so its access cannot be checked`
    );
  }
  if (stores.size === 0) stores.set(LinkedStorage.getDefaultDataset(), '(default)');
  const ruleShapes: ReadonlySet<string> = subShapes.size ? new Set([...targets.shapes, ...subShapes]) : targets.shapes;

  const asked = [...stores].map(([store, shape]) => ({
    store,
    shape,
    writes: isMutation,
    operation: o.operation as QueryAccessContext['operation'],
    shapes: ruleShapes,
    propertyShapes: targets.propertyShapes,
  }));
  for (const [store, shape] of reads?.stores ?? []) {
    const { shapes, propertyShapes } = reads!.targets;
    asked.push({ store, shape, writes: false, operation: 'select', shapes, propertyShapes });
  }
  for (const { store, shape, writes, operation, shapes, propertyShapes } of asked) {
    const access = getStoreAccess(store);
    const declared = writes ? access?.write : access?.read;
    const rule: AccessRule = declared ?? 'session';
    if (rule === 'none') {
      refuse(403, 'Query not permitted', `[linked] refused ${endpoint}: the store of ${shape} does not allow it`);
    }
    if (rule === 'session') {
      if (hasSession) continue;
      if (!writes && declared === undefined && o.mode !== 'enforce') {
        warnOnce(
          'anon:' + endpoint,
          `[linked] anonymous ${endpoint} on the generic query plane. ` +
            `This is refused (401) once rpcExposure is 'enforce'.`
        );
        continue;
      }
      refuse(401, 'Authentication required');
    }
    let allowed: boolean;
    try {
      allowed = await (rule as AccessFunction)({
        operation,
        query: o.query,
        ir: o.ir,
        shapes,
        propertyShapes,
        store,
        request,
        linkedAuth,
      });
    } catch (err) {
      if (ServerCallError.is(err)) throw err;
      refuse(
        403,
        'Query not permitted',
        `[linked] refused ${endpoint}: the access rule for ${shape} failed: ${(err as any)?.message ?? err}`
      );
    }
    if (allowed !== true) {
      if (!hasSession) refuse(401, 'Authentication required');
      refuse(403, 'Query not permitted', `[linked] refused ${endpoint}: the access rule for ${shape} refused it`);
    }
  }

  if (bulkRoot && bulkStores.size > 1) {
    const groups = [...bulkStores.values()].map((shapes) => shapes.sort().join(', '));
    refuse(
      409,
      `bulk-mutation-spans-stores: ${bulkRoot} spans ${bulkStores.size} stores (${groups.join('; ')})`,
      `[linked] refused ${endpoint}: the bulk mutation on ${bulkRoot} reaches sub-shapes in ${bulkStores.size} stores`
    );
  }

  if (isMutation && collectClientIds(o.ir).length > 0) {
    refuse(
      403,
      'Query not permitted: the server assigns the ids of new nodes',
      `[linked] refused ${endpoint}: it chooses the id of a new node`
    );
  }
}

/** Step 3 of `checkQueryAccess` for a graph query (its kind already matches the endpoint). */
async function checkGraphAccess(
  o: CheckQueryAccessOptions,
  request: any,
  linkedAuth: any,
  hasSession: boolean,
  endpoint: string
): Promise<void> {
  const q = o.ir as { kind: GraphQueryKind; graph?: unknown; recordClass?: unknown };
  if (typeof q.graph !== 'string' || !q.graph || typeof q.recordClass !== 'string' || !q.recordClass) {
    if (!hasSession) refuse(401, 'Authentication required');
    refuse(400, 'Query could not be analysed');
  }
  const graph = q.graph;
  const recordClass = q.recordClass;
  const store = storeForGraphQuery(recordClass);
  const rule = getStoreAccess(store)?.graph;
  if (rule === undefined || rule === 'none') {
    refuse(
      403,
      'Query not permitted',
      `[linked] refused ${endpoint}: the store of ${recordClass} does not allow graph queries (${q.kind} on ${graph})`
    );
  }
  let allowed: boolean;
  try {
    allowed = await rule({
      operation: 'graph',
      kind: q.kind,
      graph,
      recordClass,
      query: o.query,
      ir: o.ir,
      store,
      request,
      linkedAuth,
    });
  } catch (err) {
    if (ServerCallError.is(err)) throw err;
    refuse(
      403,
      'Query not permitted',
      `[linked] refused ${endpoint}: the graph rule for ${recordClass} failed: ${(err as any)?.message ?? err}`
    );
  }
  if (allowed !== true) {
    if (!hasSession) refuse(401, 'Authentication required');
    refuse(403, 'Query not permitted', `[linked] refused ${endpoint}: the graph rule refused ${q.kind} on ${graph}`);
  }
}
