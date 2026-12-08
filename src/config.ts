import { useSyncExternalStore } from "react";
import { logError } from "./utils/log";

/** Global options for `react-three-inspector`. */
export type InspectorConfig = {
  /**
   * Enables or disables the inspector and all controls globally.
   * Best set before rendering `<Canvas>`; disabling later unmounts controls.
   * @default true
   */
  readonly enabled?: boolean;
};

let globalEnabled = true;
const subscribers = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  subscribers.add(listener);
  return () => {
    subscribers.delete(listener);
  };
}

function getSnapshot(): boolean {
  return globalEnabled;
}

/**
 * Updates global inspector settings.
 *
 * @example
 * ```ts
 * configureInspector({ enabled: import.meta.env.DEV });
 * ```
 */
export function configureInspector(config: InspectorConfig): void {
  if (config.enabled === undefined || config.enabled === globalEnabled) return;
  globalEnabled = config.enabled;

  // Snapshot the set so add/delete during notification won't affect this pass
  for (const listener of [...subscribers]) {
    try {
      listener();
    } catch (error) {
      logError("Failed to notify an inspector config subscriber:", error);
    }
  }
}

/** @internal Returns the current global `enabled` state. */
export function useInspectorEnabled(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
