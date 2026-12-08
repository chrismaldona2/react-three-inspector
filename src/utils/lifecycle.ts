import type { Dispose } from "../internal-types";
import { logError } from "./log";

/** @internal Wraps a disposer so it runs at most once, even if it throws. */
export function once(fn: Dispose): Dispose {
  let pending: Dispose | null = fn;
  return () => {
    if (pending === null) return;

    // Clear before invoking so re-entrant calls or throws still count as run and release the closure
    const run = pending;
    pending = null;
    run();
  };
}

/** @internal Runs a synchronous `run` callback, invoking `rollback` if it throws. */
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

/** @internal Runs every disposer in reverse order, rethrowing the first error if any fail. */
export function disposeAll(disposers: Dispose[]): void {
  const errors: unknown[] = [];
  let dispose: Dispose | undefined;

  // Drain in reverse so child controls and subfolders clean up before parent groups
  while ((dispose = disposers.pop())) {
    try {
      dispose();
    } catch (error) {
      errors.push(error);
    }
  }

  for (let i = 1; i < errors.length; i++)
    logError("Additional cleanup error:", errors[i]);

  if (errors.length > 0) throw errors[0];
}

/** @internal Runs a callback once a lazy import resolves, returning a cancel function. */
export function whenLoaded<M>(
  load: Promise<M>,
  onLoad: (module: M) => void,
  errorLabel: string,
): Dispose {
  let cancelled = false;

  load
    .then((module) => {
      if (!cancelled) onLoad(module);
    })
    .catch((error) => {
      if (!cancelled) logError(errorLabel, error);
    });

  return () => {
    cancelled = true;
  };
}
