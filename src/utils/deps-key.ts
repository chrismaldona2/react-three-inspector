const refIds = new WeakMap<WeakKey, number>();
let nextId = 1;

/** Returns a stable numeric ID for an object, function, or unregistered symbol. */
function idOf(key: WeakKey): number {
  const existing = refIds.get(key);
  if (existing !== undefined) return existing;

  const id = nextId++;
  refIds.set(key, id);
  return id;
}

/** Converts a dependency value into a collision-free string token. */
function tokenOf(value: unknown): string {
  switch (typeof value) {
    case "object":
      return value === null ? "null" : `obj:${idOf(value)}`;
    case "function":
      return `obj:${idOf(value)}`;
    case "symbol": {
      const registered = Symbol.keyFor(value);
      return registered === undefined
        ? `sym:${idOf(value)}`
        : `sym:for:${registered}`;
    }
    case "number":
      return Object.is(value, -0) ? "number:-0" : `number:${value}`;
    default:
      return `${typeof value}:${String(value)}`;
  }
}

/** @internal Collapses a variable-length dependency array into a single stable React dep key. */
export function depsKey(deps?: readonly unknown[]): string {
  if (!deps || deps.length === 0) return "";
  return JSON.stringify(deps.map(tokenOf));
}
