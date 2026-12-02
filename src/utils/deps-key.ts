type IdStore<K> = {
  get(key: K): number | undefined;
  set(key: K, value: number): unknown;
};

const objectIds = new WeakMap<object, number>();
const symbolIds = new Map<symbol, number>();
let nextId = 1;

/** Returns a stable numeric ID for an object or symbol, assigning one if needed. */
function getId<K>(store: IdStore<K>, key: K): number {
  const existing = store.get(key);
  if (existing !== undefined) return existing;

  const id = nextId++;
  store.set(key, id);
  return id;
}

/** Converts a dependency value into a unique string token. */
function tokenOf(value: unknown): string {
  if (value === null) return "null";

  if (value === undefined) return "undefined";

  if (typeof value === "object" || typeof value === "function")
    return `obj:${getId(objectIds, value)}`;

  if (typeof value === "symbol") return `sym:${getId(symbolIds, value)}`;

  if (Object.is(value, -0)) return "number:-0";

  return `${typeof value}:${String(value)}`;
}

/** @internal Builds a stable string key for a dependency array. */
export function depsKey(deps: readonly unknown[]): string {
  if (deps.length === 0) return "";
  return JSON.stringify(deps.map(tokenOf));
}
