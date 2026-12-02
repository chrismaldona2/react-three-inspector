import { useEffect, useRef } from "react";
import type { WebGPURenderer } from "three/webgpu";
import { useInspectorEnabled } from "./config";
import type {
  FolderNode,
  FolderOptions,
  InspectorControlsOptions,
  MountedControls,
  Schema,
  SchemaOf,
} from "./types";
import { depsKey } from "./utils/deps-key";
import { logError } from "./utils/log";
import { resolveWebGPURenderer, useRenderer } from "./utils/renderer";

// Shared empty array to avoid allocation issues
const NO_DEPS: readonly unknown[] = [];

/**
 * Registers a group of controls in the inspector.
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
  const P extends object = {},
>(
  name: string,
  schema: SchemaOf<T, P>,
  options?: InspectorControlsOptions,
): void {
  const renderer = useRenderer();
  const inspectorEnabled = useInspectorEnabled();
  const enabled = inspectorEnabled && (options?.enabled ?? true);
  const collapsed = options?.collapsed;
  const remountKey = depsKey(options?.deps ?? NO_DEPS);

  const latest = useRef({ schema: schema as Schema, collapsed });
  const mounted = useRef<MountedControls | null>(null);

  // Commit latest schema before mount or sync effects read it
  useEffect(() => {
    latest.current = { schema: schema as Schema, collapsed };
  });

  // Mount controls
  useEffect(() => {
    if (!enabled) return;

    const webgpuRenderer = resolveWebGPURenderer(renderer);
    if (!webgpuRenderer) return;

    const handle = mountLazily(webgpuRenderer, name, () => latest.current);
    mounted.current = handle;

    return () => {
      if (mounted.current === handle) mounted.current = null;
      handle.dispose();
    };
  }, [renderer, name, enabled, remountKey]);

  // Synchronization
  useEffect(() => {
    mounted.current?.sync();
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
  const P extends object = {},
>(children: SchemaOf<T, P>, options?: FolderOptions): FolderNode {
  return {
    isFolder: true,
    children: children as Schema,
    options,
  };
}

// Loads the mount module on demand
function mountLazily(
  renderer: WebGPURenderer,
  name: string,
  getState: () => { readonly schema: Schema; readonly collapsed?: boolean },
): MountedControls {
  let cancelled = false;
  let controls: MountedControls | null = null;

  import("./core/mount")
    .then(({ mountInspectorControls }) => {
      if (cancelled) return;
      controls = mountInspectorControls(
        renderer,
        name,
        () => getState().schema,
        {
          collapsed: getState().collapsed,
        },
      );
    })
    .catch((error) => {
      if (!cancelled) logError(`Failed to mount "${name}":`, error);
    });

  return {
    sync() {
      controls?.sync();
    },
    dispose() {
      cancelled = true;
      const mounted = controls;
      controls = null;
      mounted?.dispose();
    },
  };
}
