const seenWarnings = new Set<string>();

/** @internal Prefix prepended to library warnings and errors. */
export const PREFIX = "[react-three-inspector]";

/** @internal Logs a library-prefixed warning once per unique message. */
export function warnOnce(message: string): void {
  if (seenWarnings.has(message)) return;
  seenWarnings.add(message);
  console.warn(`${PREFIX} ${message}`);
}

/** @internal Logs a library-prefixed error. */
export function logError(message: string, error?: unknown): void {
  if (error !== undefined) {
    console.error(`${PREFIX} ${message}`, error);
  } else {
    console.error(`${PREFIX} ${message}`);
  }
}

/** @internal Creates a library-prefixed `Error`. */
export function createError(message: string): Error {
  return new Error(`${PREFIX} ${message}`);
}

/** @internal Clears recorded warnings for `warnOnce`. Intended for tests. */
export function resetWarnings(): void {
  seenWarnings.clear();
}
