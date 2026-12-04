import { useEffect } from "react";
import { logError } from "./utils/log";
import { useWebGPURenderer } from "./utils/renderer";
import { useInspectorEnabled } from "./config";

/** Initializes the inspector for the current R3F renderer when globally enabled. */
export function useInspector(): void {
  const enabled = useInspectorEnabled();
  const renderer = useWebGPURenderer(enabled);

  useEffect(() => {
    if (!enabled || !renderer) return;

    let cancelled = false;

    import("./adapter/inspector")
      .then(({ ensureInspector }) => {
        if (!cancelled) ensureInspector(renderer);
      })
      .catch((error) => {
        if (!cancelled) logError("Failed to initialize inspector:", error);
      });

    return () => {
      cancelled = true;
    };
  }, [enabled, renderer]);
}
