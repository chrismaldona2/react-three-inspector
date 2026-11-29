import { useSyncExternalStore } from "react";

export interface InspectorConfig {
  readonly enabled?: boolean;
}

let globalEnabled = true;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): boolean {
  return globalEnabled;
}

export function configureInspector(config: InspectorConfig): void {
  if (config.enabled === undefined || config.enabled === globalEnabled) return;
  globalEnabled = config.enabled;
  for (const listener of [...listeners]) listener();
}

export function useInspectorEnabled(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
