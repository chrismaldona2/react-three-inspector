import { useThree } from "@react-three/fiber";
import type { WebGPURenderer } from "three/webgpu";
import { isWebGPURenderer } from "./guards";
import { warnOnce } from "./log";
import { useEffect } from "react";

type RendererState = {
  readonly renderer?: unknown;
  readonly gl?: unknown;
};

/** @internal Returns the active R3F `WebGPURenderer`, or `null`. Warns once when `warn` is true and an unsupported renderer is present. */
export function useWebGPURenderer(warn: boolean): WebGPURenderer | null {
  const renderer = useThree((state) => {
    const { renderer, gl } = state as unknown as RendererState;
    return renderer ?? gl;
  });
  const webgpu = isWebGPURenderer(renderer) ? renderer : null;

  useEffect(() => {
    if (warn && renderer != null && webgpu === null) {
      warnOnce(
        "Three.js Inspector requires WebGPURenderer (WebGPU or WebGL 2 backend).",
      );
    }
  }, [warn, renderer, webgpu]);

  return webgpu;
}
