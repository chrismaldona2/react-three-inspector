import { useEffect, useRef } from "react";
import type { WebGPURenderer } from "three/webgpu";
import type { MountedControls, MountOptions } from "./internal-types";
import type {
  FolderNode,
  FolderOptions,
  InspectorControlsOptions,
  Schema,
  SchemaOf,
} from "./types";
import { useInspectorRenderer } from "./use-inspector-renderer";
import { depsKey } from "./utils/deps-key";
import { whenLoaded } from "./utils/lifecycle";
import { logError } from "./utils/log";

type MountState = MountOptions & { readonly schema: Schema };

/** Loads and mounts the controls module on demand. */
function mountLazily(
  renderer: WebGPURenderer,
  name: string,
  getState: () => MountState,
): MountedControls {
  // Dynamic import keeps Inspector and three.js addons out of the initial bundle when disabled
  let controls: MountedControls | null = null;
  const cancelLoad = whenLoaded(
    import("./core/mount"),
    ({ mountInspectorControls }) => {
      const { collapsed, listen } = getState();
      controls = mountInspectorControls(
        renderer,
        name,
        () => getState().schema,
        { collapsed, listen },
      );
    },
    `Failed to mount "${name}":`,
  );

  return {
    sync: () => {
      controls?.sync();
    },
    dispose: () => {
      cancelLoad();
      const mounted = controls;
      controls = null;
      try {
        mounted?.dispose();
      } catch (error) {
        logError(`Failed to dispose "${name}":`, error);
      }
    },
  };
}

/**
 * Registers a group of controls in the inspector.
 *
 * @remarks Must be rendered inside an R3F `<Canvas>`.
 *
 * @example
 * ```tsx
 * useInspectorControls("Material", {
 *   roughness: { target: material, property: "roughness", min: 0, max: 1 },
 *   metalness: { target: material, property: "metalness", min: 0, max: 1 },
 *   color: { target: material, property: "color" },
 * });
 * ```
 */
export function useInspectorControls<
  T extends Record<string, unknown>,
  const P extends object = Record<never, never>,
>(
  name: string,
  schema: SchemaOf<T, P>,
  options?: InspectorControlsOptions,
): void {
  const renderer = useInspectorRenderer(options?.enabled ?? true);
  const collapsed = options?.collapsed;
  const listen = options?.listen;
  const remountKey = depsKey(options?.deps);

  const state: MountState = { schema: schema as Schema, collapsed, listen };
  const latest = useRef(state);
  const controlsRef = useRef<MountedControls | null>(null);

  // Effect order matters: commit latest state before mount or sync effects read it
  useEffect(() => {
    latest.current = state;
  });

  useEffect(() => {
    if (!renderer) return;

    const handle = mountLazily(renderer, name, () => latest.current);
    controlsRef.current = handle;

    return () => {
      controlsRef.current = null;
      handle.dispose();
    };
  }, [renderer, name, remountKey]);

  useEffect(() => {
    controlsRef.current?.sync();
  });
}

/**
 * Creates a nested folder in an inspector controls schema.
 *
 * @example
 * ```tsx
 * useInspectorControls("Scene", {
 *   Lighting: folder(
 *     {
 *       intensity: { target: light, property: "intensity", min: 0, max: 10 },
 *       color: { target: light, property: "color" },
 *     },
 *     { collapsed: true },
 *   ),
 * });
 * ```
 */
export function folder<
  T extends Record<string, unknown>,
  const P extends object = Record<never, never>,
>(children: SchemaOf<T, P>, options?: FolderOptions): FolderNode {
  return {
    isFolder: true,
    children: children as Schema,
    options,
  };
}
