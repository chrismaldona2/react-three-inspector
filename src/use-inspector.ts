import { useEffect } from "react";
import { useInspectorEnabled } from "./config";
import { logError } from "./utils/log";
import { resolveWebGPURenderer, useRenderer } from "./utils/renderer";

export function useInspector(): void {
  const renderer = useRenderer();
  const enabled = useInspectorEnabled();

  useEffect(() => {
    if (!enabled) return;

    const gpuRenderer = resolveWebGPURenderer(renderer);
    if (!gpuRenderer) return;

    let cancelled = false;

    import("./adapter/inspector")
      .then(({ ensureInspector }) => {
        if (!cancelled) ensureInspector(gpuRenderer);
      })
      .catch((error) => {
        if (!cancelled) logError("Failed to initialize inspector:", error);
      });

    return () => {
      cancelled = true;
    };
  }, [renderer, enabled]);
}
