const refIds = new WeakMap<WeakKey, number>();
let nextId = 1;

/** Returns a stable numeric ID for an object, function, or unregistered symbol. */
function getId(key: WeakKey): number {
  const existing = refIds.get(key);
  if (existing !== undefined) return existing;

  const id = nextId++;
  refIds.set(key, id);
  return id;
}

/** Converts a dependency value into a unique string token. */
function tokenOf(value: unknown): string {
  if (value === null) return "null";
  if (value === undefined) return "undefined";

  if (typeof value === "object" || typeof value === "function")
    return `obj:${getId(value)}`;

  if (typeof value === "symbol") {
    const registered = Symbol.keyFor(value);
    if (registered !== undefined) return `sym:for:${registered}`;
    return `sym:${getId(value)}`;
  }

  if (Object.is(value, -0)) return "number:-0";

  return `${typeof value}:${String(value)}`;
}

/** @internal Builds a stable string key for a dependency array. */
export function depsKey(deps?: readonly unknown[]): string {
  if (!deps || deps.length === 0) return "";
  return JSON.stringify(deps.map(tokenOf));
}
