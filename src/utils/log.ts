const PREFIX = "[react-three-inspector]";
const seenWarnings = new Set<string>();

export function warnOnce(message: string): void {
  if (seenWarnings.has(message)) return;
  seenWarnings.add(message);
  console.warn(`${PREFIX} ${message}`);
}

export function logError(message: string, error?: unknown): void {
  if (error !== undefined) {
    console.error(`${PREFIX} ${message}`, error);
  } else {
    console.error(`${PREFIX} ${message}`);
  }
}

export function createError(message: string): Error {
  return new Error(`${PREFIX} ${message}`);
}

/** Clears seen warnings. Intended for testing. */
export function resetWarnings(): void {
  seenWarnings.clear();
}
