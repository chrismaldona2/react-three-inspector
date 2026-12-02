import { useEffect } from "react";
import { useInspectorEnabled } from "./config";
import { logError } from "./utils/log";
import { resolveWebGPURenderer, useRenderer } from "./utils/renderer";

/** Initializes the inspector for the current R3F renderer when globally enabled. */
export function useInspector(): void {
  const renderer = useRenderer();
  const enabled = useInspectorEnabled();

  useEffect(() => {
    if (!enabled) return;

    const webgpuRenderer = resolveWebGPURenderer(renderer);
    if (!webgpuRenderer) return;

    let cancelled = false;

    import("./adapter/inspector")
      .then(({ ensureInspector }) => {
        if (!cancelled) ensureInspector(webgpuRenderer);
      })
      .catch((error) => {
        if (!cancelled) logError("Failed to initialize inspector:", error);
      });

    return () => {
      cancelled = true;
    };
  }, [renderer, enabled]);
}
