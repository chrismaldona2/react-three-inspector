import { useEffect } from "react";
import { useInspectorRenderer } from "./use-inspector-renderer";
import { whenLoaded } from "./utils/lifecycle";

/**
 * Initializes the inspector for the current R3F renderer when globally enabled.
 *
 * @remarks Must be rendered inside an R3F `<Canvas>`.
 */
export function useInspector(): void {
  const renderer = useInspectorRenderer();

  useEffect(() => {
    if (!renderer) return;

    return whenLoaded(
      import("./adapter/inspector"),
      ({ ensureInspector }) => ensureInspector(renderer),
      "Failed to initialize inspector:",
    );
  }, [renderer]);
}
