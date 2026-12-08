import { useEffect } from "react";
import { useThree } from "@react-three/fiber";
import type { WebGPURenderer } from "three/webgpu";
import { useInspectorEnabled } from "./config";
import { isWebGPURenderer } from "./utils/guards";
import { warnOnce } from "./utils/log";

type RendererState = {
  readonly renderer?: unknown;
  readonly gl?: unknown;
};

// R3F v9 exposes `gl`; v10 may expose `renderer`
function selectRenderer(state: object): unknown {
  const { renderer, gl } = state as RendererState;
  return renderer ?? gl;
}

/** @internal Returns the active `WebGPURenderer`, or `null` when disabled or unsupported. */
export function useInspectorRenderer(enabled = true): WebGPURenderer | null {
  const active = useInspectorEnabled() && enabled;
  const renderer = useThree(selectRenderer);
  const webgpu = isWebGPURenderer(renderer) ? renderer : null;
  const unsupported = active && renderer != null && webgpu === null;

  useEffect(() => {
    if (unsupported)
      warnOnce(
        "Three.js Inspector requires WebGPURenderer (WebGPU or WebGL 2 backend).",
      );
  }, [unsupported]);

  return active ? webgpu : null;
}
