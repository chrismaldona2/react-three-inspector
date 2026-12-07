import { useEffect, useRef } from "react";
import type { WebGPURenderer } from "three/webgpu";
import { useInspectorEnabled } from "./config";
import type {
  FolderNode,
  FolderOptions,
  InspectorControlsOptions,
  Schema,
  SchemaOf,
} from "./types";
import { depsKey } from "./utils/deps-key";
import { logError } from "./utils/log";
import { useWebGPURenderer } from "./utils/renderer";
import type { MountedControls, MountOptions } from "./internal-types";

type MountState = MountOptions & { readonly schema: Schema };

// Loads the mount module on demand
function mountLazily(
  renderer: WebGPURenderer,
  name: string,
  getState: () => MountState,
): MountedControls {
  let cancelled = false;
  let controls: MountedControls | null = null;

  import("./core/mount")
    .then(({ mountInspectorControls }) => {
      if (cancelled) return;
      const { collapsed, listen } = getState();
      controls = mountInspectorControls(
        renderer,
        name,
        () => getState().schema,
        { collapsed, listen },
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
  const P extends object = Record<never, never>,
>(
  name: string,
  schema: SchemaOf<T, P>,
  options?: InspectorControlsOptions,
): void {
  const enabled = useInspectorEnabled() && (options?.enabled ?? true);
  const renderer = useWebGPURenderer(enabled);
  const collapsed = options?.collapsed;
  const listen = options?.listen;
  const remountKey = depsKey(options?.deps);

  const latest = useRef<MountState>({
    schema: schema as Schema,
    collapsed,
    listen,
  });
  const mounted = useRef<MountedControls | null>(null);

  // Commit latest schema before mount or sync effects read it
  useEffect(() => {
    latest.current = { schema: schema as Schema, collapsed, listen };
  });

  // Mount controls
  useEffect(() => {
    if (!enabled || !renderer) return;

    const handle = mountLazily(renderer, name, () => latest.current);
    mounted.current = handle;

    return () => {
      if (mounted.current === handle) mounted.current = null;
      handle.dispose();
    };
  }, [enabled, renderer, name, remountKey]);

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
  const P extends object = Record<never, never>,
>(children: SchemaOf<T, P>, options?: FolderOptions): FolderNode {
  return {
    isFolder: true,
    children: children as Schema,
    options,
  };
}
