import type { Dispose } from "../internal-types";
import { logError } from "./log";

/** @internal Wraps a disposer so it runs at most once. */
export function once(fn: Dispose): Dispose {
  let done = false;
  return () => {
    if (done) return;
    done = true;
    fn();
  };
}

/** @internal Runs `run`, invoking `rollback` if it throws without masking the original error. */
export function withRollback<T>(
  run: () => T,
  rollback: () => void,
  context: string,
): T {
  try {
    return run();
  } catch (error) {
    try {
      rollback();
    } catch (cleanupError) {
      logError(`Cleanup failed after ${context}:`, cleanupError);
    }
    throw error;
  }
}

/**
 * @internal Runs all disposers in reverse order and empties the array.
 * Rethrows the first error and logs any others.
 */
export function disposeAll(disposers: Dispose[]): void {
  let firstError: unknown;
  let hasError = false;

  // Reverse order so child controls and subfolders go before their parent groups
  for (let i = disposers.length - 1; i >= 0; i--) {
    try {
      disposers[i]();
    } catch (error) {
      if (!hasError) {
        firstError = error;
        hasError = true;
      } else {
        logError("Additional cleanup error:", error);
      }
    }
  }

  disposers.length = 0;
  if (hasError) throw firstError;
}
