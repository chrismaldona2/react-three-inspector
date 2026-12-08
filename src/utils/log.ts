const PREFIX = "[react-three-inspector]";
const MAX_SEEN_WARNINGS = 200;
const seenWarnings = new Set<string>();

/** @internal Error prefixed with the library identifier. */
export class InspectorError extends Error {
  constructor(message: string) {
    super(`${PREFIX} ${message}`);
    this.name = "InspectorError";
  }
}

/** @internal Logs a prefixed warning once per unique key. */
export function warnOnce(message: string, key = message): void {
  if (seenWarnings.has(key) || seenWarnings.size >= MAX_SEEN_WARNINGS) return;
  seenWarnings.add(key);
  console.warn(`${PREFIX} ${message}`);
}

/** @internal Logs a prefixed error message. */
export function logError(message: string, ...details: unknown[]): void {
  console.error(`${PREFIX} ${message}`, ...details);
}

/** @internal Clears recorded warnings for `warnOnce`. Intended for tests. */
export function resetWarnings(): void {
  seenWarnings.clear();
}

/** @internal Extracts a readable message from an unknown thrown value. */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
