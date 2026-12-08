import { useSyncExternalStore } from "react";
import { logError } from "./utils/log";

/** Global options for `react-three-inspector`. */
export type InspectorConfig = {
  /**
   * Enables or disables the inspector and all controls globally.
   * Best set before rendering `<Canvas>`; disabling at runtime unmounts
   * controls and hides any attached inspector UI.
   * @default true
   */
  readonly enabled?: boolean;

  /**
   * Shows or hides the inspector UI without unmounting controls or triggering
   * React re-renders. Useful for keyboard shortcuts (e.g., toggling with `H`).
   * @default true
   */
  readonly visible?: boolean;
};

type Store<T> = {
  readonly get: () => T;
  readonly set: (value: T) => void;
  readonly subscribe: (listener: () => void) => () => void;
};

function createStore<T>(initial: T): Store<T> {
  let value = initial;
  const subscribers = new Set<() => void>();

  return {
    get: () => value,
    set: (next: T) => {
      if (Object.is(next, value)) return;
      value = next;

      // Snapshot the set so add/delete during notification won't affect this pass
      for (const listener of [...subscribers]) {
        try {
          listener();
        } catch (error) {
          logError("Failed to notify an inspector config subscriber:", error);
        }
      }
    },
    subscribe: (listener: () => void) => {
      subscribers.add(listener);
      return () => {
        subscribers.delete(listener);
      };
    },
  };
}

const enabledStore = createStore(true);
const visibleStore = createStore(true);

/**
 * Updates global inspector settings.
 *
 * @example
 * ```ts
 * configureInspector({ enabled: import.meta.env.DEV });
 * configureInspector({ visible: false });
 * ```
 */
export function configureInspector(config: InspectorConfig): void {
  if (config.enabled !== undefined) enabledStore.set(config.enabled);
  if (config.visible !== undefined) visibleStore.set(config.visible);
}

/**
 * Toggles global inspector UI visibility without unmounting controls.
 * Returns the new `visible` state.
 */
export function toggleInspector(): boolean {
  const next = !visibleStore.get();
  visibleStore.set(next);
  return next;
}

/**
 * Returns the configured global `visible` state (independent of `enabled`).
 */
export function isInspectorVisible(): boolean {
  return visibleStore.get();
}

/** @internal Returns the current global `enabled` state for React hooks. */
export function useInspectorEnabled(): boolean {
  return useSyncExternalStore(
    enabledStore.subscribe,
    enabledStore.get,
    enabledStore.get,
  );
}

/** @internal Returns whether the inspector UI should currently be shown (`enabled && visible`). */
export function isInspectorShown(): boolean {
  return enabledStore.get() && visibleStore.get();
}

/** @internal Subscribes to effective visibility changes (`enabled` or `visible`). */
export function subscribeInspectorShown(listener: () => void): () => void {
  const unsubEnabled = enabledStore.subscribe(listener);
  const unsubVisible = visibleStore.subscribe(listener);
  return () => {
    unsubEnabled();
    unsubVisible();
  };
}
