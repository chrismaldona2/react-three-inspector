const objectIds = new WeakMap<object, number>();
const symbolIds = new Map<symbol, number>();
let nextId = 1;

function tokenOf(value: unknown): string {
  if (value === null) return "null";
  if (value === undefined) return "undefined";

  const type = typeof value;
  if (type === "object" || type === "function") {
    const obj = value as object;
    let id = objectIds.get(obj);
    if (id === undefined) {
      id = nextId++;
      objectIds.set(obj, id);
    }
    return `obj:${id}`;
  }

  if (type === "symbol") {
    const sym = value as symbol;
    let id = symbolIds.get(sym);
    if (id === undefined) {
      id = nextId++;
      symbolIds.set(sym, id);
    }
    return `sym:${id}`;
  }

  if (type === "number" && Object.is(value, -0)) return "num:-0";
  return `${type}:${String(value)}`;
}

export function depsKey(deps: readonly unknown[]): string {
  return deps.length === 0 ? "" : JSON.stringify(deps.map(tokenOf));
}
