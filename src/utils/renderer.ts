import { useThree } from "@react-three/fiber";
import type { WebGPURenderer } from "three/webgpu";
import { isWebGPURenderer } from "./guards";
import { warnOnce } from "./log";

type RendererState = {
  readonly renderer?: unknown;
  readonly gl?: unknown;
};

/** Reads the active renderer from R3F state (supports both v10 `renderer` and v9 `gl`). */
export function useRenderer(): unknown {
  return useThree((state) => {
    const { renderer, gl } = state as unknown as RendererState;
    return renderer ?? gl;
  });
}

/** Validates a renderer as `WebGPURenderer`, warning once if an unsupported renderer is passed. */
export function resolveWebGPURenderer(
  renderer: unknown,
): WebGPURenderer | null {
  if (renderer == null) return null;

  if (!isWebGPURenderer(renderer)) {
    warnOnce(
      "Three.js Inspector requires WebGPURenderer (WebGPU or WebGL 2 backend).",
    );
    return null;
  }

  return renderer;
}
