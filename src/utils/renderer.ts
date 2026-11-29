import { useThree } from "@react-three/fiber";
import type { WebGPURenderer } from "three/webgpu";
import { isWebGPURenderer } from "./guards";
import { warnOnce } from "./log";

type RendererState = {
  readonly renderer?: unknown;
  readonly gl?: unknown;
};

export function useRenderer(): unknown {
  return useThree((s) => {
    const state = s as unknown as RendererState;
    return "renderer" in state ? state.renderer : state.gl;
  });
}

export function resolveWebGPURenderer(
  renderer: unknown,
): WebGPURenderer | null {
  if (!renderer) return null;

  if (!isWebGPURenderer(renderer)) {
    warnOnce(
      "Three.js Inspector requires WebGPURenderer (WebGPU or WebGL 2 backend).",
    );
    return null;
  }

  return renderer;
}
